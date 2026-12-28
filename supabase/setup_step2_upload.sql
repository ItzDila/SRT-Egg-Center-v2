-- 0002_master_data_and_stock.sql
-- Step 2: Master data (products, customers, customer_prices, suppliers),
-- purchases, stock_movements, product_costs, owner-only RLS, and transactional RPCs.

-- ============================================================================
-- 1. TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (char_length(trim(name)) > 0),
  unit text NOT NULL CHECK (unit IN ('eggs', 'L')),
  sale_price numeric(12,2) NOT NULL CHECK (sale_price >= 0),
  low_stock_level numeric(12,2) NOT NULL DEFAULT 0 CHECK (low_stock_level >= 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_products_updated_at ON public.products;
CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.product_costs (
  product_id uuid PRIMARY KEY REFERENCES public.products(id) ON DELETE RESTRICT,
  average_cost numeric(14,4) NOT NULL DEFAULT 0 CHECK (average_cost >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) > 0),
  type text NOT NULL CHECK (type IN ('shop', 'restaurant')),
  phone text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  opening_balance numeric(12,2) NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_customers_updated_at ON public.customers;
CREATE TRIGGER trg_customers_updated_at
  BEFORE UPDATE ON public.customers
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.customer_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  price numeric(12,2) NOT NULL CHECK (price >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (customer_id, product_id)
);

DROP TRIGGER IF EXISTS trg_customer_prices_updated_at ON public.customer_prices;
CREATE TRIGGER trg_customer_prices_updated_at
  BEFORE UPDATE ON public.customer_prices
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) > 0),
  phone text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_suppliers_updated_at ON public.suppliers;
CREATE TRIGGER trg_suppliers_updated_at
  BEFORE UPDATE ON public.suppliers
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  purchase_date date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Colombo')::date,
  notes text NOT NULL DEFAULT '',
  voided boolean NOT NULL DEFAULT false,
  void_reason text,
  voided_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  voided_at timestamptz,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.purchase_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id uuid NOT NULL REFERENCES public.purchases(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  qty numeric(12,2) NOT NULL CHECK (qty > 0),
  unit_cost numeric(14,4) NOT NULL CHECK (unit_cost > 0),
  UNIQUE (purchase_id, product_id)
);

CREATE TABLE IF NOT EXISTS public.stock_movements (
  seq bigserial NOT NULL UNIQUE,
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  qty numeric(12,2) NOT NULL CHECK (qty <> 0),
  movement_type text NOT NULL CHECK (movement_type IN ('opening', 'purchase', 'delivery', 'adjustment', 'void')),
  reference_id uuid,
  idempotency_key uuid UNIQUE,
  reason text NOT NULL DEFAULT '',
  unit_cost numeric(14,4),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_product_seq
  ON public.stock_movements (product_id, seq);

-- ============================================================================
-- 2. SEED DEFAULT PRODUCTS
-- ============================================================================

INSERT INTO public.products (name, unit, sale_price, low_stock_level, active)
VALUES
  ('Eggs', 'eggs', 40.00, 200, true),
  ('Coconut oil', 'L', 900.00, 10, true),
  ('Palm oil', 'L', 700.00, 10, true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.product_costs (product_id, average_cost)
SELECT id, 0.0000
FROM public.products
ON CONFLICT (product_id) DO NOTHING;

-- ============================================================================
-- 3. ROW LEVEL SECURITY (Owner-only on all tables; delivery uses safe RPCs)
-- ============================================================================

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'products',
    'product_costs',
    'customers',
    'customer_prices',
    'suppliers',
    'purchases',
    'purchase_items',
    'stock_movements'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', tbl);
  END LOOP;
END $$;

-- Owner-only policies for master data tables
DROP POLICY IF EXISTS "products_owner_all" ON public.products;
CREATE POLICY "products_owner_all" ON public.products
  FOR ALL TO authenticated
  USING (public.is_active_owner())
  WITH CHECK (public.is_active_owner());
GRANT SELECT, INSERT, UPDATE ON TABLE public.products TO authenticated;

DROP POLICY IF EXISTS "product_costs_owner_select" ON public.product_costs;
CREATE POLICY "product_costs_owner_select" ON public.product_costs
  FOR SELECT TO authenticated
  USING (public.is_active_owner());
GRANT SELECT ON TABLE public.product_costs TO authenticated;

DROP POLICY IF EXISTS "customers_owner_all" ON public.customers;
CREATE POLICY "customers_owner_all" ON public.customers
  FOR ALL TO authenticated
  USING (public.is_active_owner())
  WITH CHECK (public.is_active_owner());
GRANT SELECT, INSERT, UPDATE ON TABLE public.customers TO authenticated;

DROP POLICY IF EXISTS "customer_prices_owner_all" ON public.customer_prices;
CREATE POLICY "customer_prices_owner_all" ON public.customer_prices
  FOR ALL TO authenticated
  USING (public.is_active_owner())
  WITH CHECK (public.is_active_owner());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.customer_prices TO authenticated;

DROP POLICY IF EXISTS "suppliers_owner_all" ON public.suppliers;
CREATE POLICY "suppliers_owner_all" ON public.suppliers
  FOR ALL TO authenticated
  USING (public.is_active_owner())
  WITH CHECK (public.is_active_owner());
GRANT SELECT, INSERT, UPDATE ON TABLE public.suppliers TO authenticated;

-- Purchases, purchase_items, stock_movements: owner SELECT only (mutations via RPCs)
DROP POLICY IF EXISTS "purchases_owner_select" ON public.purchases;
CREATE POLICY "purchases_owner_select" ON public.purchases
  FOR SELECT TO authenticated
  USING (public.is_active_owner());
GRANT SELECT ON TABLE public.purchases TO authenticated;

DROP POLICY IF EXISTS "purchase_items_owner_select" ON public.purchase_items;
CREATE POLICY "purchase_items_owner_select" ON public.purchase_items
  FOR SELECT TO authenticated
  USING (public.is_active_owner());
GRANT SELECT ON TABLE public.purchase_items TO authenticated;

DROP POLICY IF EXISTS "stock_movements_owner_select" ON public.stock_movements;
CREATE POLICY "stock_movements_owner_select" ON public.stock_movements
  FOR SELECT TO authenticated
  USING (public.is_active_owner());
GRANT SELECT ON TABLE public.stock_movements TO authenticated;

-- ============================================================================
-- 4. INTERNAL HELPER: Validate qty precision for Eggs vs Oil
-- ============================================================================

CREATE OR REPLACE FUNCTION public._assert_valid_product_qty(p_unit text, p_qty numeric)
RETURNS void
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
BEGIN
  IF p_unit = 'eggs' AND p_qty <> trunc(p_qty) THEN
    RAISE EXCEPTION 'Eggs quantity must be a whole number (got %)', p_qty;
  END IF;
  IF p_qty <> round(p_qty, 2) THEN
    RAISE EXCEPTION 'Quantity may have at most 2 decimal places (got %)', p_qty;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public._assert_valid_product_qty(text, numeric) FROM PUBLIC, anon;

-- ============================================================================
-- 5. OWNER RPCs (SECURITY DEFINER, search_path = '', active owner check)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.update_product_settings(
  p_product_id uuid,
  p_sale_price numeric,
  p_low_stock_level numeric
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_unit text;
BEGIN
  IF NOT public.is_active_owner() THEN
    RAISE EXCEPTION 'Only an active owner can update product settings' USING ERRCODE = '42501';
  END IF;

  IF p_sale_price IS NULL OR p_sale_price < 0 THEN
    RAISE EXCEPTION 'Sale price must be zero or greater';
  END IF;
  IF p_low_stock_level IS NULL OR p_low_stock_level < 0 THEN
    RAISE EXCEPTION 'Low stock level must be zero or greater';
  END IF;

  SELECT unit INTO v_unit
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found';
  END IF;

  PERFORM public._assert_valid_product_qty(v_unit, p_low_stock_level);

  UPDATE public.products
  SET sale_price = round(p_sale_price, 2),
      low_stock_level = p_low_stock_level
  WHERE id = p_product_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_opening_stock(
  p_product_id uuid,
  p_qty numeric,
  p_unit_cost numeric
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_unit text;
  v_has_movements boolean;
BEGIN
  IF NOT public.is_active_owner() THEN
    RAISE EXCEPTION 'Only an active owner can enter opening stock' USING ERRCODE = '42501';
  END IF;

  IF p_qty IS NULL OR p_qty <= 0 THEN
    RAISE EXCEPTION 'Opening quantity must be greater than zero';
  END IF;
  IF p_unit_cost IS NULL OR p_unit_cost <= 0 THEN
    RAISE EXCEPTION 'Opening unit cost must be greater than zero';
  END IF;

  SELECT unit INTO v_unit
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found';
  END IF;

  PERFORM public._assert_valid_product_qty(v_unit, p_qty);

  SELECT EXISTS (
    SELECT 1 FROM public.stock_movements WHERE product_id = p_product_id
  ) INTO v_has_movements;

  IF v_has_movements THEN
    RAISE EXCEPTION 'Opening stock can only be entered once when the product has no movements';
  END IF;

  INSERT INTO public.stock_movements (
    product_id, qty, movement_type, reason, unit_cost, created_by
  ) VALUES (
    p_product_id, p_qty, 'opening', 'Opening stock', round(p_unit_cost, 4), auth.uid()
  );

  INSERT INTO public.product_costs (product_id, average_cost, updated_at)
  VALUES (p_product_id, round(p_unit_cost, 4), now())
  ON CONFLICT (product_id) DO UPDATE
    SET average_cost = EXCLUDED.average_cost,
        updated_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.save_purchase(
  p_id uuid,
  p_supplier_id uuid,
  p_purchase_date date,
  p_notes text,
  p_items jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_purchase_id uuid := COALESCE(p_id, gen_random_uuid());
  v_supplier_active boolean;
  v_item record;
  v_unit text;
  v_old_qty numeric;
  v_old_avg numeric(14,4);
  v_new_qty numeric;
  v_new_avg numeric(14,4);
BEGIN
  IF NOT public.is_active_owner() THEN
    RAISE EXCEPTION 'Only an active owner can save purchases' USING ERRCODE = '42501';
  END IF;

  -- Idempotency via purchases.id (supports multi-item purchases cleanly)
  IF EXISTS (SELECT 1 FROM public.purchases WHERE id = v_purchase_id) THEN
    RETURN v_purchase_id;
  END IF;

  SELECT active INTO v_supplier_active
  FROM public.suppliers
  WHERE id = p_supplier_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Supplier not found';
  END IF;
  IF NOT v_supplier_active THEN
    RAISE EXCEPTION 'Selected supplier is inactive';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Add at least one product to the purchase';
  END IF;

  INSERT INTO public.purchases (id, supplier_id, purchase_date, notes, created_by)
  VALUES (
    v_purchase_id,
    p_supplier_id,
    COALESCE(p_purchase_date, (now() AT TIME ZONE 'Asia/Colombo')::date),
    COALESCE(trim(p_notes), ''),
    auth.uid()
  );

  -- Lock products in deterministic order to avoid deadlocks
  FOR v_item IN
    SELECT
      (elem->>'product_id')::uuid AS product_id,
      (elem->>'qty')::numeric AS qty,
      (elem->>'unit_cost')::numeric AS unit_cost
    FROM jsonb_array_elements(p_items) AS elem
    ORDER BY (elem->>'product_id')::uuid
  LOOP
    IF v_item.qty IS NULL OR v_item.qty <= 0 THEN
      RAISE EXCEPTION 'Purchase quantity must be greater than zero';
    END IF;
    IF v_item.unit_cost IS NULL OR v_item.unit_cost <= 0 THEN
      RAISE EXCEPTION 'Unit cost must be greater than zero';
    END IF;

    SELECT unit INTO v_unit
    FROM public.products
    WHERE id = v_item.product_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product not found';
    END IF;

    PERFORM public._assert_valid_product_qty(v_unit, v_item.qty);

    SELECT COALESCE(SUM(qty), 0) INTO v_old_qty
    FROM public.stock_movements
    WHERE product_id = v_item.product_id;

    SELECT COALESCE(average_cost, 0) INTO v_old_avg
    FROM public.product_costs
    WHERE product_id = v_item.product_id;

    v_new_qty := v_old_qty + v_item.qty;
    v_new_avg := round(((v_old_qty * v_old_avg) + (v_item.qty * v_item.unit_cost)) / v_new_qty, 4);

    INSERT INTO public.purchase_items (purchase_id, product_id, qty, unit_cost)
    VALUES (v_purchase_id, v_item.product_id, v_item.qty, round(v_item.unit_cost, 4));

    INSERT INTO public.stock_movements (
      product_id, qty, movement_type, reference_id, reason, unit_cost, created_by
    ) VALUES (
      v_item.product_id, v_item.qty, 'purchase', v_purchase_id, 'Purchase', round(v_item.unit_cost, 4), auth.uid()
    );

    INSERT INTO public.product_costs (product_id, average_cost, updated_at)
    VALUES (v_item.product_id, v_new_avg, now())
    ON CONFLICT (product_id) DO UPDATE
      SET average_cost = EXCLUDED.average_cost,
          updated_at = now();
  END LOOP;

  RETURN v_purchase_id;
END;
$$;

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

  INSERT INTO public.stock_movements (
    product_id, qty, movement_type, idempotency_key, reason, created_by
  ) VALUES (
    p_product_id, p_qty_delta, 'adjustment', p_id, trim(p_reason), auth.uid()
  );
END;
$$;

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

    -- Replay all non-voided movements in entry order (seq ASC)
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
      IF v_mv.movement_type IN ('opening', 'purchase') THEN
        v_running_avg := round(
          ((v_running_qty * v_running_avg) + (v_mv.qty * COALESCE(v_mv.unit_cost, 0))) / (v_running_qty + v_mv.qty),
          4
        );
        v_running_qty := v_running_qty + v_mv.qty;
      ELSE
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

CREATE OR REPLACE FUNCTION public.get_stock_summary()
RETURNS TABLE (
  id uuid,
  name text,
  unit text,
  sale_price numeric(12,2),
  low_stock_level numeric(12,2),
  active boolean,
  current_qty numeric(12,2),
  average_cost numeric(14,4),
  has_movements boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_active_owner() THEN
    RAISE EXCEPTION 'Only an active owner can view stock summary' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.name,
    p.unit,
    p.sale_price,
    p.low_stock_level,
    p.active,
    COALESCE(SUM(sm.qty), 0)::numeric(12,2) AS current_qty,
    COALESCE(pc.average_cost, 0)::numeric(14,4) AS average_cost,
    (COUNT(sm.id) > 0) AS has_movements
  FROM public.products p
  LEFT JOIN public.product_costs pc ON pc.product_id = p.id
  LEFT JOIN public.stock_movements sm ON sm.product_id = p.id
  GROUP BY p.id, p.name, p.unit, p.sale_price, p.low_stock_level, p.active, pc.average_cost
  ORDER BY p.name ASC;
END;
$$;

-- ============================================================================
-- 6. DELIVERY SAFE READ RPCs (no costs, no suppliers, no opening_balance)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_delivery_customers()
RETURNS TABLE (
  id uuid,
  name text,
  type text,
  phone text,
  address text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Active account required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT c.id, c.name, c.type, c.phone, c.address
  FROM public.customers c
  WHERE c.active = true
  ORDER BY c.name ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_delivery_catalog(p_customer_id uuid DEFAULT NULL)
RETURNS TABLE (
  id uuid,
  name text,
  unit text,
  sale_price numeric(12,2),
  available_qty numeric(12,2)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Active account required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.name,
    p.unit,
    COALESCE(cp.price, p.sale_price)::numeric(12,2) AS sale_price,
    COALESCE(SUM(sm.qty), 0)::numeric(12,2) AS available_qty
  FROM public.products p
  LEFT JOIN public.customer_prices cp
    ON cp.product_id = p.id
   AND cp.customer_id = p_customer_id
  LEFT JOIN public.stock_movements sm ON sm.product_id = p.id
  WHERE p.active = true
  GROUP BY p.id, p.name, p.unit, p.sale_price, cp.price
  ORDER BY p.name ASC;
END;
$$;

-- ============================================================================
-- 7. FUNCTION EXECUTE PERMISSIONS
-- ============================================================================

REVOKE ALL ON FUNCTION public.update_product_settings(uuid, numeric, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_opening_stock(uuid, numeric, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_purchase(uuid, uuid, date, text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.adjust_stock(uuid, uuid, numeric, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.void_purchase(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_stock_summary() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_delivery_customers() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_delivery_catalog(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.update_product_settings(uuid, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_opening_stock(uuid, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_purchase(uuid, uuid, date, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_stock(uuid, uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.void_purchase(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_stock_summary() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_delivery_customers() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_delivery_catalog(uuid) TO authenticated;

-- ============================================================================
-- 8. SAMPLE CUSTOMERS & SUPPLIERS (idempotent - safe to re-run)
-- ============================================================================

INSERT INTO public.customers (name, type, phone, address, opening_balance, active)
SELECT v.name, v.type, v.phone, v.address, v.opening_balance, true
FROM (VALUES
  ('Lanka Bakers', 'restaurant', '0771234567', 'Kandy Road', 0.00),
  ('Saman Stores', 'shop', '0772345678', 'Main Street', 0.00),
  ('New City Hotel', 'restaurant', '0773456789', 'Station Road', 0.00)
) AS v(name, type, phone, address, opening_balance)
WHERE NOT EXISTS (
  SELECT 1 FROM public.customers c WHERE lower(c.name) = lower(v.name)
);

INSERT INTO public.suppliers (name, phone, address, active)
SELECT v.name, v.phone, v.address, true
FROM (VALUES
  ('Kuliyapitiya Egg Farm', '0774567890', 'Kuliyapitiya'),
  ('Kurunegala Oil Mill', '0775678901', 'Kurunegala')
) AS v(name, phone, address)
WHERE NOT EXISTS (
  SELECT 1 FROM public.suppliers s WHERE lower(s.name) = lower(v.name)
);

-- Quick check: show seeded products, customers, and suppliers
SELECT name, unit, sale_price, low_stock_level FROM public.products ORDER BY name;
SELECT name, type, phone, opening_balance, active FROM public.customers ORDER BY name;
SELECT name, phone, address, active FROM public.suppliers ORDER BY name;
