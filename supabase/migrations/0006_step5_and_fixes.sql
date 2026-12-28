-- 0006_step5_and_fixes.sql
-- Step 5 hardening and fixes (do NOT edit migrations 0001-0005; this file only replaces functions/triggers):
--   1. Step 1 helpers/trigger functions re-created with search_path = ''.
--   2. Last active owner is protected inside Postgres (not only in the app / Edge Function).
--   3. adjust_stock stores the average unit cost on the movement (used for loss value and cost replay).
--   4. void_delivery returns stock at the cost saved on the delivery and recalculates average cost.
--      void_purchase replay understands recorded costs for positive adjustments and delivery voids.
--   5. get_owner_stats: validates the date range, loss value uses the saved movement cost,
--      fixes the by-product breakdown (voided / out-of-range deliveries), and adds the overdue rule:
--      "A shop is overdue when its outstanding balance is more than 0 and its oldest unpaid debt is
--       more than 7 days old (Asia/Colombo). Payments are applied to the oldest debt first (FIFO).
--       Opening balance is treated as the oldest debt, dated from the day the customer was added;
--       a negative opening balance counts as credit."
--
-- Safe to re-run: every statement is CREATE OR REPLACE / DROP ... IF EXISTS / REVOKE / GRANT.

-- ============================================================================
-- 1. STEP 1 HELPERS WITH search_path = ''
-- ============================================================================

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.role
  FROM public.profiles p
  WHERE p.id = auth.uid()
    AND p.active = true;
$$;

CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_owner()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role = 'owner'
      AND p.active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.guard_profile_sensitive_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Allow privileged SQL/service contexts (auth.uid() IS NULL in SQL Editor / service role / migrations)
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  -- Only an active owner may change role or active status, and an owner cannot demote/deactivate themselves
  IF NEW.role IS DISTINCT FROM OLD.role OR NEW.active IS DISTINCT FROM OLD.active THEN
    IF NOT public.is_active_owner() THEN
      RAISE EXCEPTION 'Only an active owner can change role or active status'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.id = auth.uid() THEN
      RAISE EXCEPTION 'You cannot change your own role or active status'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- ============================================================================
-- 2. LAST ACTIVE OWNER PROTECTION (UPDATE and DELETE, every role incl. service role)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.guard_last_active_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.role = 'owner' AND OLD.active THEN
    IF TG_OP = 'DELETE' THEN
      -- Serialize "would this remove the last active owner?" checks so two owners
      -- demoting/deactivating each other at the same time cannot both pass.
      PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('srt_guard_last_active_owner')::bigint);
      IF NOT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.role = 'owner'
          AND p.active = true
          AND p.id <> OLD.id
      ) THEN
        RAISE EXCEPTION 'At least one active owner is required'
          USING ERRCODE = '23514';
      END IF;
      RETURN OLD;
    END IF;

    IF NEW.role <> 'owner' OR NOT NEW.active THEN
      PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('srt_guard_last_active_owner')::bigint);
      IF NOT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.role = 'owner'
          AND p.active = true
          AND p.id <> OLD.id
      ) THEN
        RAISE EXCEPTION 'At least one active owner is required'
          USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_last_active_owner ON public.profiles;
CREATE TRIGGER trg_guard_last_active_owner
  BEFORE UPDATE OR DELETE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_last_active_owner();

REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_active_user() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_active_owner() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_owner() TO authenticated;

-- ============================================================================
-- 3. ADJUST_STOCK: save the average unit cost on the adjustment movement
-- ============================================================================

CREATE OR REPLACE FUNCTION public.adjust_stock(
  p_id uuid,
  p_product_id uuid,
  p_qty_delta numeric,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_unit text;
  v_current_qty numeric;
  v_avg_cost numeric(14,4);
BEGIN
  IF NOT public.is_active_owner() THEN
    RAISE EXCEPTION 'Only an active owner can adjust stock' USING ERRCODE = '42501';
  END IF;

  IF p_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.stock_movements WHERE idempotency_key = p_id
  ) THEN
    RETURN;
  END IF;

  IF p_qty_delta IS NULL OR p_qty_delta = 0 THEN
    RAISE EXCEPTION 'Adjustment quantity cannot be zero';
  END IF;

  IF p_reason IS NULL OR char_length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'A reason is required for stock adjustments';
  END IF;

  SELECT unit INTO v_unit
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found';
  END IF;

  PERFORM public._assert_valid_product_qty(v_unit, p_qty_delta);

  SELECT COALESCE(SUM(qty), 0) INTO v_current_qty
  FROM public.stock_movements
  WHERE product_id = p_product_id;

  IF v_current_qty + p_qty_delta < 0 THEN
    RAISE EXCEPTION 'Stock cannot go below zero (current: %, adjustment: %)', v_current_qty, p_qty_delta;
  END IF;

  SELECT COALESCE(average_cost, 0) INTO v_avg_cost
  FROM public.product_costs
  WHERE product_id = p_product_id;

  INSERT INTO public.stock_movements (
    product_id, qty, movement_type, idempotency_key, reason, unit_cost, created_by
  ) VALUES (
    p_product_id, p_qty_delta, 'adjustment', p_id, trim(p_reason), COALESCE(v_avg_cost, 0), auth.uid()
  );
END;
$$;

-- ============================================================================
-- 4. VOID_DELIVERY: return stock at the saved delivery cost + recalculate average cost
--    (replaces the 0004 version; keeps the paid-delivery guard)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.void_delivery(
  p_delivery_id uuid,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_delivery record;
  v_item record;
  v_current_balance numeric(12,2);
  v_current_qty numeric;
  v_current_avg numeric(14,4);
  v_new_qty numeric;
  v_new_avg numeric(14,4);
BEGIN
  IF NOT public.is_active_owner() THEN
    RAISE EXCEPTION 'Only an active owner can void deliveries' USING ERRCODE = '42501';
  END IF;

  IF p_reason IS NULL OR char_length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'A reason is required to void a delivery';
  END IF;

  SELECT * INTO v_delivery
  FROM public.deliveries
  WHERE id = p_delivery_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery not found';
  END IF;

  IF v_delivery.status = 'voided' THEN
    RAISE EXCEPTION 'Delivery is already voided';
  END IF;

  -- Lock customer row and check if voiding would push balance below zero
  PERFORM 1 FROM public.customers WHERE id = v_delivery.customer_id FOR UPDATE;
  v_current_balance := public.customer_current_balance(v_delivery.customer_id);

  IF (v_current_balance - v_delivery.total) < 0 THEN
    RAISE EXCEPTION 'Cannot void delivery: this delivery has already been paid (balance would become negative). Void the payment first.';
  END IF;

  UPDATE public.deliveries
  SET status = 'voided',
      void_reason = trim(p_reason),
      voided_by = auth.uid(),
      voided_at = now()
  WHERE id = p_delivery_id;

  FOR v_item IN
    SELECT di.product_id, di.qty, COALESCE(dic.unit_cost, 0) AS unit_cost
    FROM public.delivery_items di
    LEFT JOIN public.delivery_item_costs dic ON dic.delivery_item_id = di.id
    WHERE di.delivery_id = p_delivery_id
    ORDER BY di.product_id
  LOOP
    PERFORM 1 FROM public.products WHERE id = v_item.product_id FOR UPDATE;

    SELECT COALESCE(SUM(sm.qty), 0) INTO v_current_qty
    FROM public.stock_movements sm
    WHERE sm.product_id = v_item.product_id;

    SELECT COALESCE(pc.average_cost, 0) INTO v_current_avg
    FROM public.product_costs pc
    WHERE pc.product_id = v_item.product_id;

    -- Return the stock at the cost saved when the delivery was made
    INSERT INTO public.stock_movements (
      product_id, qty, movement_type, reference_id, reason, unit_cost, created_by
    ) VALUES (
      v_item.product_id, v_item.qty, 'void', p_delivery_id,
      'Void delivery: ' || trim(p_reason), v_item.unit_cost, auth.uid()
    );

    -- Recalculate moving-average cost: returned stock joins inventory at its saved cost
    v_new_qty := v_current_qty + v_item.qty;
    v_new_avg := CASE
      WHEN v_new_qty > 0 THEN
        round(((v_current_qty * COALESCE(v_current_avg, 0)) + (v_item.qty * v_item.unit_cost)) / v_new_qty, 4)
      ELSE 0
    END;

    INSERT INTO public.product_costs (product_id, average_cost, updated_at)
    VALUES (v_item.product_id, v_new_avg, now())
    ON CONFLICT (product_id) DO UPDATE
      SET average_cost = EXCLUDED.average_cost,
          updated_at = now();
  END LOOP;
END;
$$;

-- ============================================================================
-- 5. VOID_PURCHASE: replay uses recorded costs for positive adjustments and delivery voids
--    (replaces the 0002 version)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.void_purchase(
  p_purchase_id uuid,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_purchase record;
  v_item record;
  v_product_name text;
  v_mv record;
  v_running_qty numeric;
  v_running_avg numeric(14,4);
BEGIN
  IF NOT public.is_active_owner() THEN
    RAISE EXCEPTION 'Only an active owner can void purchases' USING ERRCODE = '42501';
  END IF;

  IF p_reason IS NULL OR char_length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'A reason is required to void a purchase';
  END IF;

  SELECT * INTO v_purchase
  FROM public.purchases
  WHERE id = p_purchase_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Purchase not found';
  END IF;

  IF v_purchase.voided THEN
    RAISE EXCEPTION 'Purchase is already voided';
  END IF;

  -- Mark voided first so the replay excludes this purchase and all earlier voided purchases
  UPDATE public.purchases
  SET voided = true,
      void_reason = trim(p_reason),
      voided_by = auth.uid(),
      voided_at = now()
  WHERE id = p_purchase_id;

  -- Process each affected product in deterministic order
  FOR v_item IN
    SELECT pi.product_id, pi.qty
    FROM public.purchase_items pi
    WHERE pi.purchase_id = p_purchase_id
    ORDER BY pi.product_id
  LOOP
    SELECT name INTO v_product_name
    FROM public.products
    WHERE id = v_item.product_id
    FOR UPDATE;

    -- Insert reversal movement
    INSERT INTO public.stock_movements (
      product_id, qty, movement_type, reference_id, reason, created_by
    ) VALUES (
      v_item.product_id, -v_item.qty, 'void', p_purchase_id, 'Void purchase: ' || trim(p_reason), auth.uid()
    );

    -- Replay all remaining movements in entry order (seq ASC)
    v_running_qty := 0;
    v_running_avg := 0;

    FOR v_mv IN
      SELECT sm.seq, sm.qty, sm.movement_type, sm.unit_cost
      FROM public.stock_movements sm
      WHERE sm.product_id = v_item.product_id
        AND NOT (
          sm.movement_type IN ('purchase', 'void')
          AND sm.reference_id IN (SELECT p.id FROM public.purchases p WHERE p.voided = true)
        )
      ORDER BY sm.seq ASC
    LOOP
      IF v_mv.movement_type IN ('opening', 'purchase')
         OR (v_mv.movement_type = 'adjustment' AND v_mv.qty > 0)
         OR v_mv.movement_type = 'void' THEN
        -- Inflows valued at their recorded unit cost:
        -- opening, purchase, found stock (positive adjustment), returned delivery (void)
        v_running_avg := round(
          ((v_running_qty * v_running_avg) + (v_mv.qty * COALESCE(v_mv.unit_cost, v_running_avg))) / (v_running_qty + v_mv.qty),
          4
        );
        v_running_qty := v_running_qty + v_mv.qty;
      ELSE
        -- Outflows (deliveries, negative adjustments) leave the average cost unchanged
        v_running_qty := v_running_qty + v_mv.qty;
        IF v_running_qty < 0 THEN
          RAISE EXCEPTION 'Cannot void purchase: stock for % would drop below zero (to %) during movement #%',
            v_product_name, v_running_qty, v_mv.seq;
        END IF;
        IF v_running_qty = 0 THEN
          v_running_avg := 0;
        END IF;
      END IF;
    END LOOP;

    IF v_running_qty = 0 THEN
      v_running_avg := 0;
    END IF;

    INSERT INTO public.product_costs (product_id, average_cost, updated_at)
    VALUES (v_item.product_id, v_running_avg, now())
    ON CONFLICT (product_id) DO UPDATE
      SET average_cost = EXCLUDED.average_cost,
          updated_at = now();
  END LOOP;
END;
$$;

-- ============================================================================
-- 6. GET_OWNER_STATS (replaces the 0005 version)
-- ============================================================================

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
  v_today date := (now() AT TIME ZONE 'Asia/Colombo')::date;
  v_start date := COALESCE(p_start_date, (now() AT TIME ZONE 'Asia/Colombo')::date);
  v_end date := COALESCE(p_end_date, (now() AT TIME ZONE 'Asia/Colombo')::date);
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

  IF v_start > v_end THEN
    RAISE EXCEPTION 'Start date must be on or before end date';
  END IF;

  -- Sales (completed deliveries in Colombo date range; voided excluded)
  SELECT COALESCE(SUM(d.total), 0)::numeric(12,2) INTO v_sales
  FROM public.deliveries d
  WHERE d.status = 'completed'
    AND (d.delivered_at AT TIME ZONE 'Asia/Colombo')::date BETWEEN v_start AND v_end;

  -- Cost of goods sold (qty * unit_cost saved at delivery time)
  SELECT COALESCE(SUM(round(di.qty * dic.unit_cost, 2)), 0)::numeric(12,2) INTO v_cogs
  FROM public.delivery_items di
  JOIN public.deliveries d ON d.id = di.delivery_id
  JOIN public.delivery_item_costs dic ON dic.delivery_item_id = di.id
  WHERE d.status = 'completed'
    AND (d.delivered_at AT TIME ZONE 'Asia/Colombo')::date BETWEEN v_start AND v_end;

  v_profit := round(v_sales - v_cogs, 2);
  v_margin := CASE WHEN v_sales > 0 THEN round((v_profit / v_sales) * 100, 2) ELSE 0.00 END;

  -- Stock lost to negative adjustments (broken / spoiled), valued at the cost saved on the movement
  SELECT COALESCE(SUM(round(ABS(sm.qty) * COALESCE(sm.unit_cost, pc.average_cost, 0), 2)), 0)::numeric(12,2) INTO v_loss
  FROM public.stock_movements sm
  LEFT JOIN public.product_costs pc ON pc.product_id = sm.product_id
  WHERE sm.movement_type = 'adjustment'
    AND sm.qty < 0
    AND (sm.created_at AT TIME ZONE 'Asia/Colombo')::date BETWEEN v_start AND v_end;

  -- Money collected (completed payments in range)
  SELECT COALESCE(SUM(p.amount), 0)::numeric(12,2) INTO v_collected
  FROM public.payments p
  WHERE p.status = 'completed'
    AND (p.paid_at AT TIME ZONE 'Asia/Colombo')::date BETWEEN v_start AND v_end;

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

  -- Breakdown by product (only completed deliveries inside the date range)
  SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.sales DESC, t.name ASC), '[]'::jsonb) INTO v_by_product
  FROM (
    SELECT
      pr.id,
      pr.name,
      pr.unit,
      COALESCE(SUM(di.qty), 0)::numeric(12,2) AS qty,
      COALESCE(SUM(di.line_total), 0)::numeric(12,2) AS sales,
      COALESCE(SUM(round(di.qty * COALESCE(dic.unit_cost, 0), 2)), 0)::numeric(12,2) AS cogs,
      COALESCE(SUM(di.line_total - round(di.qty * COALESCE(dic.unit_cost, 0), 2)), 0)::numeric(12,2) AS profit,
      CASE
        WHEN COALESCE(SUM(di.line_total), 0) > 0
        THEN round((SUM(di.line_total - round(di.qty * COALESCE(dic.unit_cost, 0), 2)) / SUM(di.line_total)) * 100, 2)
        ELSE 0.00
      END AS margin_pct
    FROM public.products pr
    LEFT JOIN (
      SELECT di2.id, di2.product_id, di2.qty, di2.line_total
      FROM public.delivery_items di2
      JOIN public.deliveries d ON d.id = di2.delivery_id
      WHERE d.status = 'completed'
        AND (d.delivered_at AT TIME ZONE 'Asia/Colombo')::date BETWEEN v_start AND v_end
    ) di ON di.product_id = pr.id
    LEFT JOIN public.delivery_item_costs dic ON dic.delivery_item_id = di.id
    GROUP BY pr.id, pr.name, pr.unit
  ) t;

  -- Breakdown by customer (customers with completed deliveries in range)
  SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.sales DESC, t.name ASC), '[]'::jsonb) INTO v_by_customer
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
      AND (d.delivered_at AT TIME ZONE 'Asia/Colombo')::date BETWEEN v_start AND v_end
    LEFT JOIN (
      SELECT di.delivery_id, SUM(round(di.qty * dic.unit_cost, 2)) AS cost_sum
      FROM public.delivery_items di
      JOIN public.delivery_item_costs dic ON dic.delivery_item_id = di.id
      GROUP BY di.delivery_id
    ) ic ON ic.delivery_id = d.id
    GROUP BY c.id, c.name
  ) t;

  -- Daily trend (one row per day in the range, Colombo dates)
  SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.day ASC), '[]'::jsonb) INTO v_trend
  FROM (
    SELECT
      days.day::date AS day,
      COALESCE(ds.sales, 0)::numeric(12,2) AS sales,
      COALESCE(ds.profit, 0)::numeric(12,2) AS profit,
      COALESCE(ps.collected, 0)::numeric(12,2) AS collected
    FROM generate_series(v_start, v_end, interval '1 day') AS days(day)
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
        AND (d.delivered_at AT TIME ZONE 'Asia/Colombo')::date BETWEEN v_start AND v_end
      GROUP BY 1
    ) ds ON ds.d_day = days.day::date
    LEFT JOIN (
      SELECT
        (p.paid_at AT TIME ZONE 'Asia/Colombo')::date AS p_day,
        SUM(p.amount) AS collected
      FROM public.payments p
      WHERE p.status = 'completed'
        AND (p.paid_at AT TIME ZONE 'Asia/Colombo')::date BETWEEN v_start AND v_end
      GROUP BY 1
    ) ps ON ps.p_day = days.day::date
  ) t;

  -- Low stock
  SELECT COALESCE(jsonb_agg(row_to_json(s) ORDER BY s.name ASC), '[]'::jsonb) INTO v_low_stock
  FROM public.get_stock_summary() s
  WHERE s.active = true AND s.current_qty <= s.low_stock_level;

  -- Overdue shops: outstanding balance whose oldest unpaid debt is more than 7 days old.
  -- Payments are applied oldest debt first (FIFO). Opening balance is the oldest debt, dated from
  -- the day the customer was added. A negative opening balance counts as credit (advance payment).
  WITH debt_rows AS (
    SELECT c.id AS customer_id, c.created_at AS debt_at, 0 AS kind_order, c.opening_balance AS amount
    FROM public.customers c
    WHERE c.opening_balance > 0
    UNION ALL
    SELECT c.id AS customer_id, d.delivered_at AS debt_at, 1 AS kind_order, d.total AS amount
    FROM public.deliveries d
    JOIN public.customers c ON c.id = d.customer_id
    WHERE d.status = 'completed'
  ),
  paid AS (
    SELECT
      c.id AS customer_id,
      COALESCE((
        SELECT SUM(p.amount)
        FROM public.payments p
        WHERE p.customer_id = c.id
          AND p.status = 'completed'
      ), 0) + GREATEST(-c.opening_balance, 0) AS paid_amount
    FROM public.customers c
  ),
  cumulative AS (
    SELECT
      r.customer_id,
      r.debt_at,
      COALESCE(SUM(r.amount) OVER (
        PARTITION BY r.customer_id
        ORDER BY r.debt_at ASC, r.kind_order ASC, r.amount ASC
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
      ), 0) AS cum_amount,
      pa.paid_amount
    FROM debt_rows r
    JOIN paid pa ON pa.customer_id = r.customer_id
  ),
  oldest_unpaid AS (
    SELECT r.customer_id, MIN(r.debt_at) AS oldest_unpaid_at
    FROM cumulative r
    WHERE r.cum_amount > r.paid_amount
    GROUP BY r.customer_id
  )
  SELECT COALESCE(jsonb_agg(row_to_json(o) ORDER BY o.days_overdue DESC, o.balance DESC, o.name ASC), '[]'::jsonb)
  INTO v_overdue
  FROM (
    SELECT
      c.id,
      c.name,
      public.customer_current_balance(c.id) AS balance,
      ou.oldest_unpaid_at,
      (v_today - (ou.oldest_unpaid_at AT TIME ZONE 'Asia/Colombo')::date) AS days_overdue
    FROM public.customers c
    JOIN oldest_unpaid ou ON ou.customer_id = c.id
    WHERE public.customer_current_balance(c.id) > 0
      AND (v_today - (ou.oldest_unpaid_at AT TIME ZONE 'Asia/Colombo')::date) > 7
    ORDER BY days_overdue DESC, balance DESC, c.name ASC
    LIMIT 10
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

-- ============================================================================
-- 7. PERMISSIONS (re-assert; CREATE OR REPLACE keeps existing grants, this is explicit)
-- ============================================================================

REVOKE ALL ON FUNCTION public.adjust_stock(uuid, uuid, numeric, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.void_delivery(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.void_purchase(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_owner_stats(date, date) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.adjust_stock(uuid, uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.void_delivery(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.void_purchase(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_owner_stats(date, date) TO authenticated;
