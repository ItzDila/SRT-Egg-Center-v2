-- step3_verify.sql
-- Repeatable transactional test suite for Step 3 (runs inside BEGIN ... ROLLBACK).

BEGIN;

DO $$
DECLARE
  v_owner_id uuid;
  v_delivery_id uuid;
  v_eggs_id uuid;
  v_sup_id uuid := gen_random_uuid();
  v_cust_id uuid := gen_random_uuid();
  v_d1 uuid := gen_random_uuid();
  v_rec record;
  v_qty numeric;
  v_bal numeric;
  v_old_price numeric;
  v_cost_cnt int;
BEGIN
  SELECT id INTO v_owner_id FROM public.profiles WHERE role = 'owner' AND active = true LIMIT 1;
  SELECT id INTO v_delivery_id FROM public.profiles WHERE role = 'delivery' AND active = true LIMIT 1;
  IF v_owner_id IS NULL OR v_delivery_id IS NULL THEN
    RAISE EXCEPTION 'Missing active owner or delivery profile';
  END IF;

  SELECT id INTO v_eggs_id FROM public.products WHERE name = 'Eggs';

  DELETE FROM public.delivery_item_costs;
  DELETE FROM public.delivery_items;
  DELETE FROM public.deliveries;
  DELETE FROM public.purchase_items;
  DELETE FROM public.purchases;
  DELETE FROM public.stock_movements;
  UPDATE public.product_costs SET average_cost = 0;

  -- Setup as owner: 100 eggs @ Rs 30, sale_price Rs 40, customer opening balance Rs 500
  PERFORM set_config('request.jwt.claim.sub', v_owner_id::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;

  INSERT INTO public.suppliers (id, name, active) VALUES (v_sup_id, 'Test Farm', true);
  INSERT INTO public.customers (id, name, type, opening_balance, active)
  VALUES (v_cust_id, 'Test Shop', 'shop', 500.00, true);

  PERFORM public.save_purchase(
    gen_random_uuid(), v_sup_id, CURRENT_DATE, 'Init',
    jsonb_build_array(jsonb_build_object('product_id', v_eggs_id, 'qty', 100, 'unit_cost', 30))
  );
  PERFORM public.update_product_settings(v_eggs_id, 40.00, 10);

  -- Switch to delivery user
  PERFORM set_config('request.jwt.claim.sub', v_delivery_id::text, true);

  -- TEST 1: Deliver 30 eggs -> stock 70, total 1200, prev 500, new 1700
  SELECT * INTO v_rec FROM public.create_delivery(
    v_d1, v_cust_id, jsonb_build_array(jsonb_build_object('product_id', v_eggs_id, 'qty', 30))
  );
  IF v_rec.total <> 1200.00 OR v_rec.previous_balance <> 500.00 OR v_rec.new_balance <> 1700.00 THEN
    RAISE EXCEPTION 'Test 1 balance failed: %', v_rec;
  END IF;
  IF v_rec.delivery_number NOT LIKE 'SRT-D-%' THEN
    RAISE EXCEPTION 'Bad delivery number: %', v_rec.delivery_number;
  END IF;

  -- TEST 3: Double tap with same UUID creates only one record & stock stays 70
  SELECT * INTO v_rec FROM public.create_delivery(
    v_d1, v_cust_id, jsonb_build_array(jsonb_build_object('product_id', v_eggs_id, 'qty', 30))
  );
  SELECT public.get_customer_balance(v_cust_id) INTO v_bal;
  IF v_bal <> 1700.00 THEN
    RAISE EXCEPTION 'Double tap changed balance: %', v_bal;
  END IF;

  -- TEST 2: Selling more than stock (71 > 70) is refused
  BEGIN
    PERFORM * FROM public.create_delivery(
      gen_random_uuid(), v_cust_id, jsonb_build_array(jsonb_build_object('product_id', v_eggs_id, 'qty', 71))
    );
    RAISE EXCEPTION 'Expected oversell error';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%Not enough%' THEN RAISE; END IF;
  END;

  -- TEST: Delivery cannot read delivery_item_costs
  SELECT COUNT(*) INTO v_cost_cnt FROM public.delivery_item_costs;
  IF v_cost_cnt <> 0 THEN
    RAISE EXCEPTION 'Delivery read delivery_item_costs!';
  END IF;

  -- TEST 5: Changing price later does not change old delivery
  PERFORM set_config('request.jwt.claim.sub', v_owner_id::text, true);
  PERFORM public.update_product_settings(v_eggs_id, 55.00, 10);

  SELECT unit_price INTO v_old_price FROM public.delivery_items WHERE delivery_id = v_d1;
  IF v_old_price <> 40.00 THEN
    RAISE EXCEPTION 'Old delivery unit_price changed to %', v_old_price;
  END IF;

  -- TEST: Owner void_delivery returns stock (70 -> 100) and resets balance (1700 -> 500)
  PERFORM public.void_delivery(v_d1, 'Customer cancelled');
  SELECT current_qty INTO v_qty FROM public.get_stock_summary() WHERE id = v_eggs_id;
  SELECT public.get_customer_balance(v_cust_id) INTO v_bal;
  IF v_qty <> 100 OR v_bal <> 500.00 THEN
    RAISE EXCEPTION 'Void delivery failed: qty=% bal=%', v_qty, v_bal;
  END IF;

  RAISE NOTICE 'ALL STEP 3 DB TESTS PASSED';
END $$;

ROLLBACK;
