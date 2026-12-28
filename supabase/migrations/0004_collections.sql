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
