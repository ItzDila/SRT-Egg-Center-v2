-- step2_verify.sql
-- Repeatable transactional test suite for Step 2 (runs inside BEGIN ... ROLLBACK so no test data persists).
-- Run in Supabase SQL Editor after 0001_profiles_and_rls.sql and 0002_master_data_and_stock.sql.

BEGIN;

DO $$
DECLARE
  v_owner_id uuid;
  v_delivery_id uuid;
  v_eggs_id uuid;
  v_coco_id uuid;
  v_sup_id uuid := gen_random_uuid();
  v_p1 uuid := gen_random_uuid();
  v_p2 uuid := gen_random_uuid();
  v_p3 uuid := gen_random_uuid();
  v_adj uuid := gen_random_uuid();
  v_qty numeric;
  v_avg numeric(14,4);
  v_sum_qty numeric;
  v_cnt int;
BEGIN
  SELECT id INTO v_owner_id FROM public.profiles WHERE role = 'owner' AND active = true LIMIT 1;
  SELECT id INTO v_delivery_id FROM public.profiles WHERE role = 'delivery' AND active = true LIMIT 1;
  IF v_owner_id IS NULL OR v_delivery_id IS NULL THEN
    RAISE EXCEPTION 'Missing active owner or delivery profile for tests';
  END IF;

  SELECT id INTO v_eggs_id FROM public.products WHERE name = 'Eggs';
  SELECT id INTO v_coco_id FROM public.products WHERE name = 'Coconut oil';

  -- Clean any existing movements in this rolled-back test transaction
  DELETE FROM public.purchase_items;
  DELETE FROM public.purchases;
  DELETE FROM public.stock_movements;
  UPDATE public.product_costs SET average_cost = 0;

  -- Act as owner
  PERFORM set_config('request.jwt.claim.sub', v_owner_id::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;

  INSERT INTO public.suppliers (id, name, phone, address, active)
  VALUES (v_sup_id, 'Test Farm', '0770000000', 'Kuliyapitiya', true);

  -- TEST 1: Buy 100 eggs @ 30, then 100 @ 40 -> stock 200, avg 35
  PERFORM public.save_purchase(
    v_p1, v_sup_id, CURRENT_DATE, 'Batch 1',
    jsonb_build_array(jsonb_build_object('product_id', v_eggs_id, 'qty', 100, 'unit_cost', 30))
  );
  PERFORM public.save_purchase(
    v_p2, v_sup_id, CURRENT_DATE, 'Batch 2',
    jsonb_build_array(jsonb_build_object('product_id', v_eggs_id, 'qty', 100, 'unit_cost', 40))
  );

  SELECT current_qty, average_cost INTO v_qty, v_avg
  FROM public.get_stock_summary() WHERE id = v_eggs_id;
  IF v_qty <> 200 OR v_avg <> 35.0000 THEN
    RAISE EXCEPTION 'Test 1 failed: expected qty=200 avg=35, got qty=% avg=%', v_qty, v_avg;
  END IF;

  -- TEST: Double submit save_purchase with same UUID -> still 200
  PERFORM public.save_purchase(
    v_p2, v_sup_id, CURRENT_DATE, 'Batch 2 retry',
    jsonb_build_array(jsonb_build_object('product_id', v_eggs_id, 'qty', 100, 'unit_cost', 40))
  );
  SELECT current_qty INTO v_qty FROM public.get_stock_summary() WHERE id = v_eggs_id;
  IF v_qty <> 200 THEN
    RAISE EXCEPTION 'Double submit save_purchase failed: qty=%', v_qty;
  END IF;

  -- TEST: Deliver 50 (simulated movement), void second purchase -> 50 eggs @ 30
  RESET ROLE;
  INSERT INTO public.stock_movements (product_id, qty, movement_type, reason, created_by)
  VALUES (v_eggs_id, -50, 'delivery', 'Simulated delivery', v_owner_id);

  SET LOCAL ROLE authenticated;
  PERFORM public.void_purchase(v_p2, 'Wrong invoice');

  SELECT current_qty, average_cost INTO v_qty, v_avg
  FROM public.get_stock_summary() WHERE id = v_eggs_id;
  IF v_qty <> 50 OR v_avg <> 30.0000 THEN
    RAISE EXCEPTION 'Void after delivery failed: expected qty=50 avg=30, got qty=% avg=%', v_qty, v_avg;
  END IF;

  -- TEST: Refuses already voided purchase
  BEGIN
    PERFORM public.void_purchase(v_p2, 'Void again');
    RAISE EXCEPTION 'Expected already-voided error';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%already voided%' THEN RAISE; END IF;
  END;

  -- TEST: Two-product purchase + double submit adjust_stock + negative stock blocked
  PERFORM public.save_purchase(
    v_p3, v_sup_id, CURRENT_DATE, 'Multi item',
    jsonb_build_array(
      jsonb_build_object('product_id', v_eggs_id, 'qty', 50, 'unit_cost', 50),
      jsonb_build_object('product_id', v_coco_id, 'qty', 10, 'unit_cost', 800)
    )
  );
  PERFORM public.adjust_stock(v_adj, v_eggs_id, -10, 'Broken');
  PERFORM public.adjust_stock(v_adj, v_eggs_id, -10, 'Broken retry');
  SELECT current_qty INTO v_qty FROM public.get_stock_summary() WHERE id = v_eggs_id;
  IF v_qty <> 90 THEN
    RAISE EXCEPTION 'Adjust idempotency failed: expected 90, got %', v_qty;
  END IF;

  BEGIN
    PERFORM public.adjust_stock(gen_random_uuid(), v_eggs_id, -500, 'Too much');
    RAISE EXCEPTION 'Expected negative stock error';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%below zero%' THEN RAISE; END IF;
  END;

  -- TEST: Void two purchases one after another (v_p3, then v_p1 -> blocked because 50 delivered!)
  PERFORM public.void_purchase(v_p3, 'Undo multi');
  SELECT current_qty, average_cost INTO v_qty, v_avg
  FROM public.get_stock_summary() WHERE id = v_eggs_id;
  IF v_qty <> 40 OR v_avg <> 30.0000 THEN
    RAISE EXCEPTION 'Second void failed: expected qty=40 avg=30, got qty=% avg=%', v_qty, v_avg;
  END IF;

  BEGIN
    PERFORM public.void_purchase(v_p1, 'Should fail because 50 delivered + 10 broken');
    RAISE EXCEPTION 'Expected void negative stock error';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%below zero%' THEN RAISE; END IF;
  END;

  -- TEST: Stock equals sum of movements
  SELECT COALESCE(SUM(qty), 0) INTO v_sum_qty FROM public.stock_movements WHERE product_id = v_eggs_id;
  IF v_sum_qty <> v_qty THEN
    RAISE EXCEPTION 'Stock summary (%) != SUM(movements) (%)', v_qty, v_sum_qty;
  END IF;

  -- TEST: Delivery role blocked from cost, supplier, purchases, stock_movements, and owner RPCs
  PERFORM set_config('request.jwt.claim.sub', v_delivery_id::text, true);
  SELECT COUNT(*) INTO v_cnt FROM public.product_costs;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Delivery read product_costs!'; END IF;
  SELECT COUNT(*) INTO v_cnt FROM public.suppliers;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Delivery read suppliers!'; END IF;
  SELECT COUNT(*) INTO v_cnt FROM public.purchases;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Delivery read purchases!'; END IF;
  SELECT COUNT(*) INTO v_cnt FROM public.stock_movements;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Delivery read stock_movements!'; END IF;

  BEGIN
    PERFORM * FROM public.get_stock_summary();
    RAISE EXCEPTION 'Delivery called owner function get_stock_summary!';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    NULL; -- expected
  END;

  RAISE NOTICE 'ALL STEP 2 DB TESTS PASSED';
END $$;

ROLLBACK;
