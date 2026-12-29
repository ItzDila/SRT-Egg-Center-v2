-- 0008_catalog_products_backfill.sql
-- Restore the default catalog after data-only wipes without changing stock,
-- prices, or any existing product row. Names are matched case-insensitively.

BEGIN;

DO $backfill_catalog$
DECLARE
  v_item record;
  v_product_id uuid;
  v_existing_unit text;
BEGIN
  FOR v_item IN
    SELECT *
    FROM (VALUES
      ('Eggs', 'eggs'),
      ('Palm Oil', 'L'),
      ('Coconut Oil', 'L')
    ) AS required_products(product_name, product_unit)
  LOOP
    v_product_id := NULL;
    v_existing_unit := NULL;

    SELECT p.id, p.unit
      INTO v_product_id, v_existing_unit
    FROM public.products AS p
    WHERE lower(btrim(p.name)) = lower(v_item.product_name)
    ORDER BY p.created_at, p.id
    LIMIT 1;

    IF v_product_id IS NULL THEN
      INSERT INTO public.products (name, unit, sale_price, low_stock_level, active)
      VALUES (v_item.product_name, v_item.product_unit, 0, 0, true)
      RETURNING id INTO v_product_id;
    ELSIF v_existing_unit <> v_item.product_unit THEN
      RAISE EXCEPTION
        'Existing product "%" has unit "%"; expected "%". Review this product before applying catalog backfill.',
        v_item.product_name, v_existing_unit, v_item.product_unit;
    ELSE
      -- An inactive catalog row should be available in sales and price screens.
      -- Do not alter its name, price, low-stock threshold, or stock history.
      UPDATE public.products
      SET active = true
      WHERE id = v_product_id AND active = false;
    END IF;

    INSERT INTO public.product_costs (product_id, average_cost)
    VALUES (v_product_id, 0)
    ON CONFLICT (product_id) DO NOTHING;
  END LOOP;
END;
$backfill_catalog$;

COMMIT;

-- Verify the required products and their cost records.
SELECT p.id, p.name, p.unit, p.active, p.sale_price, p.low_stock_level,
       pc.average_cost,
       COALESCE(SUM(sm.qty), 0)::numeric(12,2) AS current_qty
FROM public.products AS p
LEFT JOIN public.product_costs AS pc ON pc.product_id = p.id
LEFT JOIN public.stock_movements AS sm ON sm.product_id = p.id
WHERE lower(btrim(p.name)) IN ('eggs', 'palm oil', 'coconut oil')
GROUP BY p.id, p.name, p.unit, p.active, p.sale_price, p.low_stock_level, pc.average_cost
ORDER BY lower(p.name);
