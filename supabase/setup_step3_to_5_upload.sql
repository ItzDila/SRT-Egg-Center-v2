-- setup_step3_to_5_upload.sql
-- One-paste bundle for projects that already ran setup_step1_upload.sql and setup_step2_upload.sql
-- (or migrations 0001 and 0002). Contains, in order:
--   * 0003_deliveries.sql
--   * 0004_collections.sql
--   * 0005_stats.sql
--   * 0006_step5_and_fixes.sql
-- Safe to re-run. After running this, deploy the admin-users Edge Function (see supabase/README.md)
-- and run the verification files in supabase/tests/.
-- Source of truth is always the numbered files in supabase/migrations/; do not edit applied migrations.

-- ============================================================================
-- BEGIN 0003_deliveries.sql
-- ============================================================================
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


-- ============================================================================
-- BEGIN 0004_collections.sql
-- ============================================================================
-- 0004_collections.sql
-- Step 4: Collections (owner-only) - payments, SRT-R-000001 numbering,
-- updated customer_current_balance, void_delivery paid-guard, and statement RPCs.

-- ============================================================================
-- 1. SEQUENCE & PAYMENTS TABLE
-- ============================================================================

CREATE SEQUENCE IF NOT EXISTS public.payment_number_seq START 1 INCREMENT 1;

CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY,
  receipt_number text NOT NULL UNIQUE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  method text NOT NULL CHECK (method IN ('cash', 'bank', 'cheque')),
  reference text NOT NULL DEFAULT '',
  cheque_date date,
  note text NOT NULL DEFAULT '',
  received_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  paid_at timestamptz NOT NULL DEFAULT now(),
  previous_balance numeric(12,2) NOT NULL,
  new_balance numeric(12,2) NOT NULL,
  status text NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'voided')),
  void_reason text,
  voided_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  voided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payments_customer ON public.payments (customer_id, paid_at DESC);

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.payments FROM anon;
REVOKE ALL ON TABLE public.payments FROM authenticated;

DROP POLICY IF EXISTS "payments_owner_select" ON public.payments;
CREATE POLICY "payments_owner_select" ON public.payments
  FOR SELECT TO authenticated
  USING (public.is_active_owner());
GRANT SELECT ON TABLE public.payments TO authenticated;

-- ============================================================================
-- 2. UPDATE BALANCE HELPER & VOID_DELIVERY GUARD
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
      - COALESCE((
        SELECT SUM(p.amount)
        FROM public.payments p
        WHERE p.customer_id = c.id
          AND p.status = 'completed'
      ), 0)
    FROM public.customers c
    WHERE c.id = p_customer_id
  ), 0)::numeric(12,2);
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
  v_current_balance numeric(12,2);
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

-- ============================================================================
-- 3. PAYMENT & STATEMENT RPCs (OWNER-ONLY)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_payment(
  p_id uuid,
  p_customer_id uuid,
  p_amount numeric,
  p_method text,
  p_reference text DEFAULT '',
  p_cheque_date date DEFAULT NULL,
  p_note text DEFAULT ''
)
RETURNS TABLE (
  id uuid,
  receipt_number text,
  customer_id uuid,
  amount numeric(12,2),
  method text,
  reference text,
  cheque_date date,
  note text,
  received_by uuid,
  paid_at timestamptz,
  previous_balance numeric(12,2),
  new_balance numeric(12,2),
  status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_payment_id uuid := COALESCE(p_id, gen_random_uuid());
  v_existing record;
  v_prev_balance numeric(12,2);
  v_new_balance numeric(12,2);
  v_amount numeric(12,2);
  v_number text;
  v_now timestamptz := now();
BEGIN
  IF NOT public.is_active_owner() THEN
    RAISE EXCEPTION 'Only an active owner can record payments' USING ERRCODE = '42501';
  END IF;

  -- Idempotency
  SELECT p.* INTO v_existing
  FROM public.payments p
  WHERE p.id = v_payment_id;

  IF FOUND THEN
    RETURN QUERY
    SELECT
      v_existing.id,
      v_existing.receipt_number,
      v_existing.customer_id,
      v_existing.amount,
      v_existing.method,
      v_existing.reference,
      v_existing.cheque_date,
      v_existing.note,
      v_existing.received_by,
      v_existing.paid_at,
      v_existing.previous_balance,
      v_existing.new_balance,
      v_existing.status;
    RETURN;
  END IF;

  IF p_method NOT IN ('cash', 'bank', 'cheque') THEN
    RAISE EXCEPTION 'Payment method must be cash, bank, or cheque';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero';
  END IF;

  v_amount := round(p_amount, 2);

  IF p_method = 'cheque' THEN
    IF p_reference IS NULL OR char_length(trim(p_reference)) = 0 THEN
      RAISE EXCEPTION 'Cheque number is required';
    END IF;
    IF p_cheque_date IS NULL THEN
      RAISE EXCEPTION 'Cheque date is required';
    END IF;
  END IF;

  -- Lock customer row
  PERFORM 1 FROM public.customers c WHERE c.id = p_customer_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Customer not found';
  END IF;

  v_prev_balance := public.customer_current_balance(p_customer_id);

  IF v_prev_balance <= 0 THEN
    RAISE EXCEPTION 'This customer has no balance due';
  END IF;

  IF v_amount > v_prev_balance THEN
    RAISE EXCEPTION 'Amount (Rs %) is more than the balance due (Rs %)', v_amount, v_prev_balance;
  END IF;

  v_new_balance := round(v_prev_balance - v_amount, 2);
  v_number := 'SRT-R-' || lpad(nextval('public.payment_number_seq')::text, 6, '0');

  INSERT INTO public.payments (
    id, receipt_number, customer_id, amount, method, reference, cheque_date,
    note, received_by, paid_at, previous_balance, new_balance, status
  ) VALUES (
    v_payment_id, v_number, p_customer_id, v_amount, p_method,
    COALESCE(trim(p_reference), ''), p_cheque_date, COALESCE(trim(p_note), ''),
    auth.uid(), v_now, v_prev_balance, v_new_balance, 'completed'
  );

  RETURN QUERY
  SELECT
    v_payment_id,
    v_number,
    p_customer_id,
    v_amount,
    p_method,
    COALESCE(trim(p_reference), ''),
    p_cheque_date,
    COALESCE(trim(p_note), ''),
    auth.uid(),
    v_now,
    v_prev_balance,
    v_new_balance,
    'completed'::text;
END;
$$;

CREATE OR REPLACE FUNCTION public.void_payment(
  p_payment_id uuid,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_payment record;
BEGIN
  IF NOT public.is_active_owner() THEN
    RAISE EXCEPTION 'Only an active owner can void payments' USING ERRCODE = '42501';
  END IF;

  IF p_reason IS NULL OR char_length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'A reason is required to void a payment';
  END IF;

  SELECT * INTO v_payment
  FROM public.payments
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found';
  END IF;

  IF v_payment.status = 'voided' THEN
    RAISE EXCEPTION 'Payment is already voided';
  END IF;

  UPDATE public.payments
  SET status = 'voided',
      void_reason = trim(p_reason),
      voided_by = auth.uid(),
      voided_at = now()
  WHERE id = p_payment_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_outstanding_customers()
RETURNS TABLE (
  id uuid,
  name text,
  type text,
  phone text,
  address text,
  balance numeric(12,2),
  oldest_delivery_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_active_owner() THEN
    RAISE EXCEPTION 'Only an active owner can view collections' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    c.id,
    c.name,
    c.type,
    c.phone,
    c.address,
    public.customer_current_balance(c.id) AS balance,
    (
      SELECT MIN(d.delivered_at)
      FROM public.deliveries d
      WHERE d.customer_id = c.id AND d.status = 'completed'
    ) AS oldest_delivery_at
  FROM public.customers c
  WHERE public.customer_current_balance(c.id) > 0
  ORDER BY public.customer_current_balance(c.id) DESC, oldest_delivery_at ASC NULLS LAST, c.name ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_payment_receipt(p_payment_id uuid)
RETURNS TABLE (
  id uuid,
  receipt_number text,
  paid_at timestamptz,
  received_by_name text,
  customer_name text,
  customer_phone text,
  customer_address text,
  amount numeric(12,2),
  method text,
  reference text,
  cheque_date date,
  note text,
  previous_balance numeric(12,2),
  new_balance numeric(12,2),
  status text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_active_owner() THEN
    RAISE EXCEPTION 'Only an active owner can view payment receipts' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.receipt_number,
    p.paid_at,
    pr.full_name,
    c.name,
    c.phone,
    c.address,
    p.amount,
    p.method,
    p.reference,
    p.cheque_date,
    p.note,
    p.previous_balance,
    p.new_balance,
    p.status
  FROM public.payments p
  JOIN public.profiles pr ON pr.id = p.received_by
  JOIN public.customers c ON c.id = p.customer_id
  WHERE p.id = p_payment_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_customer_statement(p_customer_id uuid)
RETURNS TABLE (
  entry_id uuid,
  entry_type text,
  ref_number text,
  entry_at timestamptz,
  description text,
  debit numeric(12,2),
  credit numeric(12,2),
  running_balance numeric(12,2),
  status text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_opening numeric(12,2);
BEGIN
  IF NOT public.is_active_owner() THEN
    RAISE EXCEPTION 'Only an active owner can view customer statements' USING ERRCODE = '42501';
  END IF;

  SELECT opening_balance INTO v_opening
  FROM public.customers
  WHERE id = p_customer_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Customer not found';
  END IF;

  RETURN QUERY
  WITH raw_entries AS (
    SELECT
      d.id AS entry_id,
      'delivery'::text AS entry_type,
      d.delivery_number AS ref_number,
      d.delivered_at AS entry_at,
      'Delivery'::text AS description,
      d.total AS debit,
      0.00::numeric(12,2) AS credit,
      d.status
    FROM public.deliveries d
    WHERE d.customer_id = p_customer_id
    UNION ALL
    SELECT
      p.id AS entry_id,
      'payment'::text AS entry_type,
      p.receipt_number AS ref_number,
      p.paid_at AS entry_at,
      ('Payment (' || p.method || CASE WHEN p.reference <> '' THEN ' - ' || p.reference ELSE '' END || ')')::text AS description,
      0.00::numeric(12,2) AS debit,
      p.amount AS credit,
      p.status
    FROM public.payments p
    WHERE p.customer_id = p_customer_id
  )
  SELECT
    r.entry_id,
    r.entry_type,
    r.ref_number,
    r.entry_at,
    r.description,
    r.debit,
    r.credit,
    (
      v_opening + SUM(
        CASE WHEN r.status = 'completed' THEN (r.debit - r.credit) ELSE 0 END
      ) OVER (ORDER BY r.entry_at ASC, r.ref_number ASC)
    )::numeric(12,2) AS running_balance,
    r.status
  FROM raw_entries r
  ORDER BY r.entry_at ASC, r.ref_number ASC;
END;
$$;

-- ============================================================================
-- 4. PERMISSIONS
-- ============================================================================

REVOKE ALL ON FUNCTION public.create_payment(uuid, uuid, numeric, text, text, date, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.void_payment(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_outstanding_customers() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_payment_receipt(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_customer_statement(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_payment(uuid, uuid, numeric, text, text, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.void_payment(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_outstanding_customers() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_payment_receipt(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_customer_statement(uuid) TO authenticated;


-- ============================================================================
-- BEGIN 0005_stats.sql
-- ============================================================================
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


-- ============================================================================
-- BEGIN 0006_step5_and_fixes.sql
-- ============================================================================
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
