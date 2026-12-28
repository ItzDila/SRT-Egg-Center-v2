-- 0003_deliveries.sql
-- Step 3: Deliveries, delivery_items, delivery_item_costs (owner-only),
-- sequential SRT-D-000001 numbering, transactional create_delivery & void_delivery.

-- ============================================================================
-- 1. SEQUENCE & TABLES
-- ============================================================================

CREATE SEQUENCE IF NOT EXISTS public.delivery_number_seq START 1 INCREMENT 1;

CREATE TABLE IF NOT EXISTS public.deliveries (
  id uuid PRIMARY KEY,
  delivery_number text NOT NULL UNIQUE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  delivered_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  delivered_at timestamptz NOT NULL DEFAULT now(),
  total numeric(12,2) NOT NULL CHECK (total > 0),
  previous_balance numeric(12,2) NOT NULL,
  new_balance numeric(12,2) NOT NULL,
  status text NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'voided')),
  void_reason text,
  voided_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  voided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_deliveries_customer ON public.deliveries (customer_id, delivered_at DESC);
CREATE INDEX IF NOT EXISTS idx_deliveries_user ON public.deliveries (delivered_by, delivered_at DESC);

CREATE TABLE IF NOT EXISTS public.delivery_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_id uuid NOT NULL REFERENCES public.deliveries(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  qty numeric(12,2) NOT NULL CHECK (qty > 0),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  line_total numeric(12,2) NOT NULL CHECK (line_total >= 0),
  UNIQUE (delivery_id, product_id)
);

CREATE TABLE IF NOT EXISTS public.delivery_item_costs (
  delivery_item_id uuid PRIMARY KEY REFERENCES public.delivery_items(id) ON DELETE RESTRICT,
  unit_cost numeric(14,4) NOT NULL CHECK (unit_cost >= 0)
);

-- ============================================================================
-- 2. ROW LEVEL SECURITY
-- ============================================================================

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['deliveries', 'delivery_items', 'delivery_item_costs']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', tbl);
  END LOOP;
END $$;

-- Deliveries: active owner reads all; active delivery reads only own
DROP POLICY IF EXISTS "deliveries_select_owner_or_own" ON public.deliveries;
CREATE POLICY "deliveries_select_owner_or_own" ON public.deliveries
  FOR SELECT TO authenticated
  USING (
    public.is_active_owner()
    OR (public.is_active_user() AND delivered_by = auth.uid())
  );
GRANT SELECT ON TABLE public.deliveries TO authenticated;

-- Delivery items: active owner reads all; active delivery reads items of own deliveries
DROP POLICY IF EXISTS "delivery_items_select_owner_or_own" ON public.delivery_items;
CREATE POLICY "delivery_items_select_owner_or_own" ON public.delivery_items
  FOR SELECT TO authenticated
  USING (
    public.is_active_owner()
    OR (
      public.is_active_user()
      AND EXISTS (
        SELECT 1 FROM public.deliveries d
        WHERE d.id = delivery_id AND d.delivered_by = auth.uid()
      )
    )
  );
GRANT SELECT ON TABLE public.delivery_items TO authenticated;

-- Delivery item costs: strictly owner-only
DROP POLICY IF EXISTS "delivery_item_costs_owner_select" ON public.delivery_item_costs;
CREATE POLICY "delivery_item_costs_owner_select" ON public.delivery_item_costs
  FOR SELECT TO authenticated
  USING (public.is_active_owner());
GRANT SELECT ON TABLE public.delivery_item_costs TO authenticated;

-- ============================================================================
-- 3. BALANCE HELPER & RPCs
-- ============================================================================

CREATE OR REPLACE FUNCTION public.customer_current_balance(p_customer_id uuid)
RETURNS numeric(12,2)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((
    SELECT c.opening_balance
      + COALESCE((
        SELECT SUM(d.total)
        FROM public.deliveries d
        WHERE d.customer_id = c.id
          AND d.status = 'completed'
      ), 0)
    FROM public.customers c
    WHERE c.id = p_customer_id
  ), 0)::numeric(12,2);
$$;

CREATE OR REPLACE FUNCTION public.get_customer_balance(p_customer_id uuid)
RETURNS numeric(12,2)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Active account required' USING ERRCODE = '42501';
  END IF;

  RETURN public.customer_current_balance(p_customer_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.create_delivery(
  p_id uuid,
  p_customer_id uuid,
  p_items jsonb
)
RETURNS TABLE (
  id uuid,
  delivery_number text,
  customer_id uuid,
  delivered_by uuid,
  delivered_at timestamptz,
  total numeric(12,2),
  previous_balance numeric(12,2),
  new_balance numeric(12,2),
  status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_delivery_id uuid := COALESCE(p_id, gen_random_uuid());
  v_existing record;
  v_customer_active boolean;
  v_prev_balance numeric(12,2);
  v_total numeric(12,2) := 0;
  v_new_balance numeric(12,2);
  v_number text;
  v_item record;
  v_prod record;
  v_available numeric;
  v_price numeric(12,2);
  v_avg_cost numeric(14,4);
  v_line_total numeric(12,2);
  v_item_id uuid;
  v_now timestamptz := now();
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Active account required to create a delivery' USING ERRCODE = '42501';
  END IF;

  -- Idempotency: return existing delivery if already saved with this client UUID
  SELECT d.* INTO v_existing
  FROM public.deliveries d
  WHERE d.id = v_delivery_id;

  IF FOUND THEN
    RETURN QUERY
    SELECT
      v_existing.id,
      v_existing.delivery_number,
      v_existing.customer_id,
      v_existing.delivered_by,
      v_existing.delivered_at,
      v_existing.total,
      v_existing.previous_balance,
      v_existing.new_balance,
      v_existing.status;
    RETURN;
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Add at least one item to the delivery';
  END IF;

  -- Lock customer row so balance snapshot is consistent
  SELECT c.active INTO v_customer_active
  FROM public.customers c
  WHERE c.id = p_customer_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Customer not found';
  END IF;
  IF NOT v_customer_active THEN
    RAISE EXCEPTION 'Selected customer is inactive';
  END IF;

  v_prev_balance := public.customer_current_balance(p_customer_id);
  v_number := 'SRT-D-' || lpad(nextval('public.delivery_number_seq')::text, 6, '0');

  -- Insert header first with placeholder total; updated after items are validated
  INSERT INTO public.deliveries (
    id, delivery_number, customer_id, delivered_by, delivered_at,
    total, previous_balance, new_balance, status
  ) VALUES (
    v_delivery_id, v_number, p_customer_id, auth.uid(), v_now,
    0.01, v_prev_balance, v_prev_balance, 'completed'
  );

  -- Lock products in deterministic order to prevent race conditions on last stock
  FOR v_item IN
    SELECT
      (elem->>'product_id')::uuid AS product_id,
      (elem->>'qty')::numeric AS qty
    FROM jsonb_array_elements(p_items) AS elem
    ORDER BY (elem->>'product_id')::uuid
  LOOP
    IF v_item.qty IS NULL OR v_item.qty <= 0 THEN
      RAISE EXCEPTION 'Quantity must be greater than zero';
    END IF;

    SELECT p.id, p.name, p.unit, p.sale_price, p.active
    INTO v_prod
    FROM public.products p
    WHERE p.id = v_item.product_id
    FOR UPDATE;

    IF NOT FOUND OR NOT v_prod.active THEN
      RAISE EXCEPTION 'Product is not available';
    END IF;

    PERFORM public._assert_valid_product_qty(v_prod.unit, v_item.qty);

    SELECT COALESCE(SUM(sm.qty), 0) INTO v_available
    FROM public.stock_movements sm
    WHERE sm.product_id = v_item.product_id;

    IF v_available < v_item.qty THEN
      RAISE EXCEPTION 'Not enough % in stock. Only % % left.', v_prod.name, v_available, v_prod.unit;
    END IF;

    SELECT COALESCE(cp.price, v_prod.sale_price) INTO v_price
    FROM public.products p
    LEFT JOIN public.customer_prices cp
      ON cp.product_id = p.id
     AND cp.customer_id = p_customer_id
    WHERE p.id = v_item.product_id;

    SELECT COALESCE(pc.average_cost, 0) INTO v_avg_cost
    FROM public.product_costs pc
    WHERE pc.product_id = v_item.product_id;

    v_line_total := round(v_item.qty * v_price, 2);
    v_total := round(v_total + v_line_total, 2);

    INSERT INTO public.delivery_items (delivery_id, product_id, qty, unit_price, line_total)
    VALUES (v_delivery_id, v_item.product_id, v_item.qty, v_price, v_line_total)
    RETURNING public.delivery_items.id INTO v_item_id;

    INSERT INTO public.delivery_item_costs (delivery_item_id, unit_cost)
    VALUES (v_item_id, COALESCE(v_avg_cost, 0));

    INSERT INTO public.stock_movements (
      product_id, qty, movement_type, reference_id, reason, created_by
    ) VALUES (
      v_item.product_id, -v_item.qty, 'delivery', v_delivery_id, 'Delivery ' || v_number, auth.uid()
    );
  END LOOP;

  IF v_total <= 0 THEN
    RAISE EXCEPTION 'Delivery total must be greater than zero';
  END IF;

  v_new_balance := round(v_prev_balance + v_total, 2);

  UPDATE public.deliveries d
  SET total = v_total,
      new_balance = v_new_balance
  WHERE d.id = v_delivery_id;

  RETURN QUERY
  SELECT
    v_delivery_id,
    v_number,
    p_customer_id,
    auth.uid(),
    v_now,
    v_total,
    v_prev_balance,
    v_new_balance,
    'completed'::text;
END;
$$;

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

  UPDATE public.deliveries
  SET status = 'voided',
      void_reason = trim(p_reason),
      voided_by = auth.uid(),
      voided_at = now()
  WHERE id = p_delivery_id;

  FOR v_item IN
    SELECT di.product_id, di.qty
    FROM public.delivery_items di
    WHERE di.delivery_id = p_delivery_id
    ORDER BY di.product_id
  LOOP
    PERFORM 1 FROM public.products WHERE id = v_item.product_id FOR UPDATE;

    INSERT INTO public.stock_movements (
      product_id, qty, movement_type, reference_id, reason, created_by
    ) VALUES (
      v_item.product_id, v_item.qty, 'void', p_delivery_id, 'Void delivery: ' || trim(p_reason), auth.uid()
    );
  END LOOP;
END;
$$;

-- Safe view/RPC for delivery note details (excludes costs; respects owner vs own)
CREATE OR REPLACE FUNCTION public.get_delivery_receipt(p_delivery_id uuid)
RETURNS TABLE (
  id uuid,
  delivery_number text,
  delivered_at timestamptz,
  delivered_by_name text,
  customer_name text,
  customer_phone text,
  customer_address text,
  total numeric(12,2),
  previous_balance numeric(12,2),
  new_balance numeric(12,2),
  status text,
  items jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_del record;
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Active account required' USING ERRCODE = '42501';
  END IF;

  SELECT d.*, pr.full_name AS driver_name, c.name AS cust_name, c.phone AS cust_phone, c.address AS cust_address
  INTO v_del
  FROM public.deliveries d
  JOIN public.profiles pr ON pr.id = d.delivered_by
  JOIN public.customers c ON c.id = d.customer_id
  WHERE d.id = p_delivery_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery not found';
  END IF;

  IF NOT public.is_active_owner() AND v_del.delivered_by <> auth.uid() THEN
    RAISE EXCEPTION 'You can only view your own deliveries' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    v_del.id,
    v_del.delivery_number,
    v_del.delivered_at,
    v_del.driver_name,
    v_del.cust_name,
    v_del.cust_phone,
    v_del.cust_address,
    v_del.total,
    v_del.previous_balance,
    v_del.new_balance,
    v_del.status,
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'product_name', p.name,
          'unit', p.unit,
          'qty', di.qty,
          'unit_price', di.unit_price,
          'line_total', di.line_total
        )
        ORDER BY p.name
      )
      FROM public.delivery_items di
      JOIN public.products p ON p.id = di.product_id
      WHERE di.delivery_id = v_del.id
    ), '[]'::jsonb);
END;
$$;

-- ============================================================================
-- 4. PERMISSIONS
-- ============================================================================

REVOKE ALL ON FUNCTION public.customer_current_balance(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_customer_balance(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_delivery(uuid, uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.void_delivery(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_delivery_receipt(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_customer_balance(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_delivery(uuid, uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.void_delivery(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_delivery_receipt(uuid) TO authenticated;
