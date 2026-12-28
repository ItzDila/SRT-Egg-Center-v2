-- step5_verify.sql
-- Repeatable transactional test suite for Step 5 (runs inside BEGIN ... ROLLBACK).

BEGIN;

DO $$
DECLARE
  v_owner_id uuid;
  v_delivery_id uuid;
  v_eggs_id uuid;
  v_sup_id uuid := gen_random_uuid();
  v_cust_id uuid := gen_random_uuid();
  v_d1 uuid := gen_random_uuid();
  v_d2 uuid := gen_random_uuid();
  v_stats jsonb;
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

  -- Cost Rs 35, sale price Rs 40
  PERFORM public.save_purchase(
    gen_random_uuid(), v_sup_id, CURRENT_DATE, 'Init',
    jsonb_build_array(jsonb_build_object('product_id', v_eggs_id, 'qty', 100, 'unit_cost', 35))
  );
  PERFORM public.update_product_settings(v_eggs_id, 40.00, 10);

  -- TEST 1: Sell 10 eggs at Rs 40 that cost Rs 35 -> sales 400, profit 50, margin 12.5%
  PERFORM * FROM public.create_delivery(
    v_d1, v_cust_id, jsonb_build_array(jsonb_build_object('product_id', v_eggs_id, 'qty', 10))
  );

  -- Sell another 5 eggs and void it -> should disappear from stats
  PERFORM * FROM public.create_delivery(
    v_d2, v_cust_id, jsonb_build_array(jsonb_build_object('product_id', v_eggs_id, 'qty', 5))
  );
  PERFORM public.void_delivery(v_d2, 'Test void');

  v_stats := public.get_owner_stats(
    (now() AT TIME ZONE 'Asia/Colombo')::date,
    (now() AT TIME ZONE 'Asia/Colombo')::date
  );

  IF (v_stats->>'sales')::numeric <> 400.00
     OR (v_stats->>'cogs')::numeric <> 350.00
     OR (v_stats->>'gross_profit')::numeric <> 50.00
     OR (v_stats->>'gross_margin_pct')::numeric <> 12.50 THEN
    RAISE EXCEPTION 'Test 1 stats mismatch: %', v_stats;
  END IF;

  -- TEST: Delivery role cannot call get_owner_stats
  PERFORM set_config('request.jwt.claim.sub', v_delivery_id::text, true);
  BEGIN
    PERFORM public.get_owner_stats();
    RAISE EXCEPTION 'Delivery called get_owner_stats!';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    NULL;
  END;

  RAISE NOTICE 'ALL STEP 5 DB TESTS PASSED';
END $$;

ROLLBACK;
