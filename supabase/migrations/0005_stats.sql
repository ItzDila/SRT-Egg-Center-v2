-- 0005_stats.sql
-- Step 5: Owner-only stats RPC calculated in Postgres (Asia/Colombo timezone, excluding voided records).

CREATE OR REPLACE FUNCTION public.get_owner_stats(
  p_start_date date DEFAULT (now() AT TIME ZONE 'Asia/Colombo')::date,
  p_end_date date DEFAULT (now() AT TIME ZONE 'Asia/Colombo')::date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sales numeric(12,2);
  v_cogs numeric(12,2);
  v_profit numeric(12,2);
  v_margin numeric(6,2);
  v_loss numeric(12,2);
  v_collected numeric(12,2);
  v_outstanding numeric(12,2);
  v_stock_value numeric(12,2);
  v_by_product jsonb;
  v_by_customer jsonb;
  v_trend jsonb;
  v_low_stock jsonb;
  v_overdue jsonb;
BEGIN
  IF NOT public.is_active_owner() THEN
    RAISE EXCEPTION 'Only an active owner can view stats' USING ERRCODE = '42501';
  END IF;

  -- Sales (active deliveries in Colombo date range)
  SELECT COALESCE(SUM(d.total), 0)::numeric(12,2) INTO v_sales
  FROM public.deliveries d
  WHERE d.status = 'completed'
    AND (d.delivered_at AT TIME ZONE 'Asia/Colombo')::date BETWEEN p_start_date AND p_end_date;

  -- Cost of goods sold (qty * unit_cost saved at delivery time)
  SELECT COALESCE(SUM(round(di.qty * dic.unit_cost, 2)), 0)::numeric(12,2) INTO v_cogs
  FROM public.delivery_items di
  JOIN public.deliveries d ON d.id = di.delivery_id
  JOIN public.delivery_item_costs dic ON dic.delivery_item_id = di.id
  WHERE d.status = 'completed'
    AND (d.delivered_at AT TIME ZONE 'Asia/Colombo')::date BETWEEN p_start_date AND p_end_date;

  v_profit := round(v_sales - v_cogs, 2);
  v_margin := CASE WHEN v_sales > 0 THEN round((v_profit / v_sales) * 100, 2) ELSE 0.00 END;

  -- Stock lost to negative adjustments (broken / spoiled)
  SELECT COALESCE(SUM(round(ABS(sm.qty) * COALESCE(pc.average_cost, 0), 2)), 0)::numeric(12,2) INTO v_loss
  FROM public.stock_movements sm
  LEFT JOIN public.product_costs pc ON pc.product_id = sm.product_id
  WHERE sm.movement_type = 'adjustment'
    AND sm.qty < 0
    AND (sm.created_at AT TIME ZONE 'Asia/Colombo')::date BETWEEN p_start_date AND p_end_date;

  -- Money collected (active payments in range)
  SELECT COALESCE(SUM(p.amount), 0)::numeric(12,2) INTO v_collected
  FROM public.payments p
  WHERE p.status = 'completed'
    AND (p.paid_at AT TIME ZONE 'Asia/Colombo')::date BETWEEN p_start_date AND p_end_date;

  -- Total outstanding across all customers
  SELECT COALESCE(SUM(bal), 0)::numeric(12,2) INTO v_outstanding
  FROM (
    SELECT public.customer_current_balance(c.id) AS bal
    FROM public.customers c
  ) t
  WHERE bal > 0;

  -- Current stock value
  SELECT COALESCE(SUM(round(s.current_qty * s.average_cost, 2)), 0)::numeric(12,2) INTO v_stock_value
  FROM public.get_stock_summary() s;

  -- Breakdown by product
  SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.sales DESC), '[]'::jsonb) INTO v_by_product
  FROM (
    SELECT
      pr.id,
      pr.name,
      pr.unit,
      COALESCE(SUM(di.qty), 0)::numeric(12,2) AS qty,
      COALESCE(SUM(di.line_total), 0)::numeric(12,2) AS sales,
      COALESCE(SUM(round(di.qty * dic.unit_cost, 2)), 0)::numeric(12,2) AS cogs,
      COALESCE(SUM(di.line_total - round(di.qty * dic.unit_cost, 2)), 0)::numeric(12,2) AS profit,
      CASE
        WHEN COALESCE(SUM(di.line_total), 0) > 0
        THEN round((SUM(di.line_total - round(di.qty * dic.unit_cost, 2)) / SUM(di.line_total)) * 100, 2)
        ELSE 0.00
      END AS margin_pct
    FROM public.products pr
    LEFT JOIN public.delivery_items di ON di.product_id = pr.id
    LEFT JOIN public.deliveries d ON d.id = di.delivery_id
      AND d.status = 'completed'
      AND (d.delivered_at AT TIME ZONE 'Asia/Colombo')::date BETWEEN p_start_date AND p_end_date
    LEFT JOIN public.delivery_item_costs dic ON dic.delivery_item_id = di.id AND d.id IS NOT NULL
    GROUP BY pr.id, pr.name, pr.unit
  ) t;

  -- Breakdown by customer (top active customers with sales in range)
  SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.sales DESC), '[]'::jsonb) INTO v_by_customer
  FROM (
    SELECT
      c.id,
      c.name,
      COALESCE(SUM(d.total), 0)::numeric(12,2) AS sales,
      COALESCE(SUM(ic.cost_sum), 0)::numeric(12,2) AS cogs,
      COALESCE(SUM(d.total - COALESCE(ic.cost_sum, 0)), 0)::numeric(12,2) AS profit,
      CASE
        WHEN COALESCE(SUM(d.total), 0) > 0
        THEN round((SUM(d.total - COALESCE(ic.cost_sum, 0)) / SUM(d.total)) * 100, 2)
        ELSE 0.00
      END AS margin_pct
    FROM public.customers c
    JOIN public.deliveries d ON d.customer_id = c.id
      AND d.status = 'completed'
      AND (d.delivered_at AT TIME ZONE 'Asia/Colombo')::date BETWEEN p_start_date AND p_end_date
    LEFT JOIN (
      SELECT di.delivery_id, SUM(round(di.qty * dic.unit_cost, 2)) AS cost_sum
      FROM public.delivery_items di
      JOIN public.delivery_item_costs dic ON dic.delivery_item_id = di.id
      GROUP BY di.delivery_id
    ) ic ON ic.delivery_id = d.id
    GROUP BY c.id, c.name
  ) t;

  -- Daily trend
  SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.day ASC), '[]'::jsonb) INTO v_trend
  FROM (
    SELECT
      days.day::date AS day,
      COALESCE(ds.sales, 0)::numeric(12,2) AS sales,
      COALESCE(ds.profit, 0)::numeric(12,2) AS profit,
      COALESCE(ps.collected, 0)::numeric(12,2) AS collected
    FROM generate_series(p_start_date, p_end_date, interval '1 day') AS days(day)
    LEFT JOIN (
      SELECT
        (d.delivered_at AT TIME ZONE 'Asia/Colombo')::date AS d_day,
        SUM(d.total) AS sales,
        SUM(d.total - COALESCE(ic.cost_sum, 0)) AS profit
      FROM public.deliveries d
      LEFT JOIN (
        SELECT di.delivery_id, SUM(round(di.qty * dic.unit_cost, 2)) AS cost_sum
        FROM public.delivery_items di
        JOIN public.delivery_item_costs dic ON dic.delivery_item_id = di.id
        GROUP BY di.delivery_id
      ) ic ON ic.delivery_id = d.id
      WHERE d.status = 'completed'
        AND (d.delivered_at AT TIME ZONE 'Asia/Colombo')::date BETWEEN p_start_date AND p_end_date
      GROUP BY 1
    ) ds ON ds.d_day = days.day::date
    LEFT JOIN (
      SELECT
        (p.paid_at AT TIME ZONE 'Asia/Colombo')::date AS p_day,
        SUM(p.amount) AS collected
      FROM public.payments p
      WHERE p.status = 'completed'
        AND (p.paid_at AT TIME ZONE 'Asia/Colombo')::date BETWEEN p_start_date AND p_end_date
      GROUP BY 1
    ) ps ON ps.p_day = days.day::date
  ) t;

  -- Low stock
  SELECT COALESCE(jsonb_agg(row_to_json(s)), '[]'::jsonb) INTO v_low_stock
  FROM public.get_stock_summary() s
  WHERE s.active = true AND s.current_qty <= s.low_stock_level;

  -- Overdue / top unpaid shops
  SELECT COALESCE(jsonb_agg(row_to_json(o)), '[]'::jsonb) INTO v_overdue
  FROM (
    SELECT * FROM public.get_outstanding_customers() LIMIT 10
  ) o;

  RETURN jsonb_build_object(
    'sales', v_sales,
    'cogs', v_cogs,
    'gross_profit', v_profit,
    'gross_margin_pct', v_margin,
    'loss_value', v_loss,
    'collected', v_collected,
    'total_outstanding', v_outstanding,
    'stock_value', v_stock_value,
    'by_product', v_by_product,
    'by_customer', v_by_customer,
    'daily_trend', v_trend,
    'low_stock', v_low_stock,
    'overdue_shops', v_overdue
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_owner_stats(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_owner_stats(date, date) TO authenticated;
