-- step4_verify.sql
-- Repeatable transactional test suite for Step 4 (runs inside BEGIN ... ROLLBACK).

BEGIN;

DO $$
DECLARE
  v_owner_id uuid;
  v_delivery_id uuid;
  v_eggs_id uuid;
  v_sup_id uuid := gen_random_uuid();
  v_cust_id uuid := gen_random_uuid();
  v_d1 uuid := gen_random_uuid();
  v_pay1 uuid := gen_random_uuid();
  v_pay2 uuid := gen_random_uuid();
  v_rec record;
  v_bal numeric;
  v_cnt int;
BEGIN
  SELECT id INTO v_owner_id FROM public.profiles WHERE role = 'owner' AND active = true LIMIT 1;
  SELECT id INTO v_delivery_id FROM public.profiles WHERE role = 'delivery' AND active = true LIMIT 1;
  SELECT id INTO v_eggs_id FROM public.products WHERE name = 'Eggs';

  DELETE FROM public.payments;
  DELETE FROM public.delivery_item_costs;
  DELETE FROM public.delivery_items;
  DELETE FROM public.deliveries;
  DELETE FROM public.purchase_items;
  DELETE FROM public.purchases;
  DELETE FROM public.stock_movements;
  UPDATE public.product_costs SET average_cost = 0;

  PERFORM set_config('request.jwt.claim.sub', v_owner_id::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;

  INSERT INTO public.suppliers (id, name, active) VALUES (v_sup_id, 'Test Farm', true);
  INSERT INTO public.customers (id, name, type, opening_balance, active)
  VALUES (v_cust_id, 'Test Shop', 'shop', 0.00, true);

  PERFORM public.save_purchase(
    gen_random_uuid(), v_sup_id, CURRENT_DATE, 'Init',
    jsonb_build_array(jsonb_build_object('product_id', v_eggs_id, 'qty', 100, 'unit_cost', 30))
  );
  PERFORM public.update_product_settings(v_eggs_id, 40.00, 10);

  -- Deliver 25 eggs = Rs 1000
  PERFORM * FROM public.create_delivery(
    v_d1, v_cust_id, jsonb_build_array(jsonb_build_object('product_id', v_eggs_id, 'qty', 25))
  );

  -- TEST 1: Part payment Rs 400 -> balance Rs 600
  SELECT * INTO v_rec FROM public.create_payment(
    v_pay1, v_cust_id, 400.00, 'cash', '', NULL, 'Part 1'
  );
  IF v_rec.previous_balance <> 1000.00 OR v_rec.new_balance <> 600.00 THEN
    RAISE EXCEPTION 'Test 1 failed: %', v_rec;
  END IF;

  -- Idempotency: calling again with v_pay1 returns same receipt without subtracting again
  PERFORM * FROM public.create_payment(v_pay1, v_cust_id, 400.00, 'cash', '', NULL, 'Retry');
  SELECT public.customer_current_balance(v_cust_id) INTO v_bal;
  IF v_bal <> 600.00 THEN
    RAISE EXCEPTION 'Idempotency failed: bal=%', v_bal;
  END IF;

  -- TEST 2: Overpayment Rs 601 refused
  BEGIN
    PERFORM * FROM public.create_payment(gen_random_uuid(), v_cust_id, 601.00, 'cash');
    RAISE EXCEPTION 'Expected overpayment error';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%more than the balance%' THEN RAISE; END IF;
  END;

  -- TEST 4: Voiding a delivery that has payments (1000 > balance 600) is refused
  BEGIN
    PERFORM public.void_delivery(v_d1, 'Try void paid delivery');
    RAISE EXCEPTION 'Expected void paid delivery error';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%Void the payment first%' THEN RAISE; END IF;
  END;

  -- TEST 3: Voiding a cheque payment restores balance (600 -> 1000 -> pay 600 cheque -> void cheque -> 1000)
  PERFORM * FROM public.create_payment(
    v_pay2, v_cust_id, 600.00, 'cheque', 'CHQ-101', CURRENT_DATE, ''
  );
  PERFORM public.void_payment(v_pay2, 'Returned cheque');
  SELECT public.customer_current_balance(v_cust_id) INTO v_bal;
  IF v_bal <> 600.00 THEN
    RAISE EXCEPTION 'Void cheque failed: bal=%', v_bal;
  END IF;

  -- Void first payment too -> balance 1000 -> now void_delivery succeeds
  PERFORM public.void_payment(v_pay1, 'Mistake');
  PERFORM public.void_delivery(v_d1, 'Cancelled');
  SELECT public.customer_current_balance(v_cust_id) INTO v_bal;
  IF v_bal <> 0.00 THEN
    RAISE EXCEPTION 'Expected 0.00 after voiding payment and delivery, got %', v_bal;
  END IF;

  -- TEST 5: Delivery role cannot read or create payments
  PERFORM set_config('request.jwt.claim.sub', v_delivery_id::text, true);
  SELECT COUNT(*) INTO v_cnt FROM public.payments;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Delivery read payments!'; END IF;

  BEGIN
    PERFORM * FROM public.create_payment(gen_random_uuid(), v_cust_id, 100.00, 'cash');
    RAISE EXCEPTION 'Delivery created payment!';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    NULL;
  END;

  RAISE NOTICE 'ALL STEP 4 DB TESTS PASSED';
END $$;

ROLLBACK;
