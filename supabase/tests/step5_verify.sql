-- step5_verify.sql
-- Repeatable transactional test suite for Step 5 (runs inside BEGIN ... ROLLBACK).
-- Needs an active owner profile and an active delivery profile (seed them first, see supabase/README.md).
--
--   Test 1: Period stats from real deliveries (sales, COGS, gross profit, margin, collected,
--           loss, outstanding, stock value); voided deliveries are excluded.
--   Test 2: Date range filter + by-product / by-customer breakdown (voided and out-of-range
--           deliveries excluded); start date after end date is refused.
--   Test 3: Loss value uses the unit cost saved on the adjustment; adjust_stock stores unit_cost.
--   Test 4: Overdue rule (FIFO payments, oldest unpaid debt more than 7 days old, opening balance
--           dated from customer creation) + average-cost recalculation on void_delivery/void_purchase.
--   Test 5: Delivery role cannot call get_owner_stats or read payments.

BEGIN;

DO $$
DECLARE
  v_owner_id uuid;
  v_delivery_id uuid;
  v_eggs_id uuid;
  v_sup_id uuid := gen_random_uuid();
  v_cust_id uuid := gen_random_uuid();
  v_cust_recent uuid := gen_random_uuid();
  v_cust_fifo uuid := gen_random_uuid();
  v_cust_partial uuid := gen_random_uuid();
  v_cust_opening uuid := gen_random_uuid();
  v_d1 uuid := gen_random_uuid();
  v_d2 uuid := gen_random_uuid();
  v_d_old uuid := gen_random_uuid();
  v_dt_recent uuid := gen_random_uuid();
  v_dt_fifo_old uuid := gen_random_uuid();
  v_dt_fifo_new uuid := gen_random_uuid();
  v_dt_partial uuid := gen_random_uuid();
  v_pay1 uuid := gen_random_uuid();
  v_pur2 uuid := gen_random_uuid();
  v_stats jsonb;
  v_today date := (now() AT TIME ZONE 'Asia/Colombo')::date;
  v_qty numeric;
  v_avg numeric(14,4);
  v_cnt integer;
BEGIN
  SELECT id INTO v_owner_id
  FROM public.profiles
  WHERE role = 'owner' AND active = true
  ORDER BY created_at ASC
  LIMIT 1;

  SELECT id INTO v_delivery_id
  FROM public.profiles
  WHERE role = 'delivery' AND active = true
  ORDER BY created_at ASC
  LIMIT 1;

  IF v_owner_id IS NULL OR v_delivery_id IS NULL THEN
    RAISE EXCEPTION 'Seed an active owner and an active delivery profile before running step5_verify.sql';
  END IF;

  SELECT id INTO v_eggs_id FROM public.products WHERE name = 'Eggs';
  IF v_eggs_id IS NULL THEN
    RAISE EXCEPTION 'Seed product Eggs before running step5_verify.sql';
  END IF;

  -- Clean business tables inside this transaction (everything is rolled back at the end)
  DELETE FROM public.payments;
  DELETE FROM public.delivery_item_costs;
  DELETE FROM public.delivery_items;
  DELETE FROM public.deliveries;
  DELETE FROM public.purchase_items;
  DELETE FROM public.purchases;
  DELETE FROM public.stock_movements;
  UPDATE public.product_costs SET average_cost = 0;
  UPDATE public.customers SET opening_balance = 0;

  -- ==========================================================================
  -- PHASE A (owner): stock, deliveries, adjustment, one delivery to backdate
  -- ==========================================================================
  PERFORM set_config('request.jwt.claim.sub', v_owner_id::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;

  INSERT INTO public.suppliers (id, name, active) VALUES (v_sup_id, 'Test Farm', true);
  INSERT INTO public.customers (id, name, type, opening_balance, active)
  VALUES (v_cust_id, 'Test Shop', 'shop', 0.00, true);

  -- 100 eggs at Rs 35 -> average cost Rs 35
  PERFORM public.save_purchase(
    gen_random_uuid(), v_sup_id, v_today, 'Init',
    jsonb_build_array(jsonb_build_object('product_id', v_eggs_id, 'qty', 100, 'unit_cost', 35))
  );
  PERFORM public.update_product_settings(v_eggs_id, 40.00, 10);

  -- TEST 1 setup: sell 10 eggs at Rs 40 (cost Rs 35)
  PERFORM * FROM public.create_delivery(
    v_d1, v_cust_id, jsonb_build_array(jsonb_build_object('product_id', v_eggs_id, 'qty', 10))
  );

  -- Sell 5 more eggs and void them -> must disappear from every stat
  PERFORM * FROM public.create_delivery(
    v_d2, v_cust_id, jsonb_build_array(jsonb_build_object('product_id', v_eggs_id, 'qty', 5))
  );
  PERFORM public.void_delivery(v_d2, 'Test void');

  -- TEST 3 setup: broken stock (-2 eggs) must record the average cost (Rs 35) on the movement
  PERFORM public.adjust_stock(gen_random_uuid(), v_eggs_id, -2, 'Broken eggs');
  SELECT sm.unit_cost INTO v_avg
  FROM public.stock_movements sm
  WHERE sm.product_id = v_eggs_id AND sm.movement_type = 'adjustment'
  ORDER BY sm.seq DESC
  LIMIT 1;
  IF v_avg IS DISTINCT FROM 35.0000 THEN
    RAISE EXCEPTION 'Test 3 failed: adjust_stock stored unit_cost %, expected 35.0000', v_avg;
  END IF;

  -- Deliver 3 eggs today; this delivery is moved 3 days back in Phase B (out of today's range)
  PERFORM * FROM public.create_delivery(
    v_d_old, v_cust_id, jsonb_build_array(jsonb_build_object('product_id', v_eggs_id, 'qty', 3))
  );

  -- ==========================================================================
  -- PHASE B: backdate the 3-day-old delivery
  -- ==========================================================================
  RESET ROLE;
  UPDATE public.deliveries
  SET delivered_at = now() - interval '3 days'
  WHERE id = v_d_old;
  SET LOCAL ROLE authenticated;

  -- ==========================================================================
  -- PHASE C (owner): payment + TEST 1 and TEST 2
  -- ==========================================================================
  PERFORM * FROM public.create_payment(v_pay1, v_cust_id, 100.00, 'cash');

  -- Stock now: 100 - 10 - 2 (adjustment) - 3 (old delivery) = 85 (void of 5 eggs is net zero)
  -- Balance Test Shop: 400 + 120 - 100 = 420
  v_stats := public.get_owner_stats(v_today, v_today);

  -- TEST 1: today's numbers
  IF (v_stats->>'sales')::numeric <> 400.00
     OR (v_stats->>'cogs')::numeric <> 350.00
     OR (v_stats->>'gross_profit')::numeric <> 50.00
     OR (v_stats->>'gross_margin_pct')::numeric <> 12.50
     OR (v_stats->>'collected')::numeric <> 100.00
     OR (v_stats->>'loss_value')::numeric <> 70.00
     OR (v_stats->>'total_outstanding')::numeric <> 420.00
     OR (v_stats->>'stock_value')::numeric <> 2975.00 THEN
    RAISE EXCEPTION 'Test 1 stats mismatch: %', v_stats;
  END IF;

  -- TEST 2a: by-product and by-customer breakdowns must exclude the voided delivery
  -- (5 eggs) and the 3-day-old delivery (3 eggs): only 10 eggs / Rs 400 remain today.
  IF COALESCE((SELECT (p->>'qty')::numeric FROM jsonb_array_elements(v_stats->'by_product') p WHERE p->>'name' = 'Eggs'), -1) <> 10.00
     OR COALESCE((SELECT (p->>'sales')::numeric FROM jsonb_array_elements(v_stats->'by_product') p WHERE p->>'name' = 'Eggs'), -1) <> 400.00
     OR COALESCE((SELECT (p->>'cogs')::numeric FROM jsonb_array_elements(v_stats->'by_product') p WHERE p->>'name' = 'Eggs'), -1) <> 350.00 THEN
    RAISE EXCEPTION 'Test 2 failed: by_product includes voided or out-of-range deliveries: %', v_stats->'by_product';
  END IF;
  IF COALESCE((SELECT (c->>'sales')::numeric FROM jsonb_array_elements(v_stats->'by_customer') c WHERE c->>'name' = 'Test Shop'), -1) <> 400.00 THEN
    RAISE EXCEPTION 'Test 2 failed: by_customer mismatch: %', v_stats->'by_customer';
  END IF;

  -- TEST 2b: last 7 days includes the 3-day-old Rs 120 delivery and its Rs 105 cost
  v_stats := public.get_owner_stats(v_today - 6, v_today);
  IF (v_stats->>'sales')::numeric <> 520.00
     OR (v_stats->>'cogs')::numeric <> 455.00
     OR (v_stats->>'gross_profit')::numeric <> 65.00
     OR (v_stats->>'gross_margin_pct')::numeric <> 12.50
     OR jsonb_array_length(v_stats->'daily_trend') <> 7 THEN
    RAISE EXCEPTION 'Test 2 range stats mismatch: %', v_stats;
  END IF;
  IF COALESCE((SELECT (p->>'qty')::numeric FROM jsonb_array_elements(v_stats->'by_product') p WHERE p->>'name' = 'Eggs'), -1) <> 13.00 THEN
    RAISE EXCEPTION 'Test 2 range by_product mismatch: %', v_stats->'by_product';
  END IF;

  -- TEST 2c: start date after end date is refused
  BEGIN
    PERFORM public.get_owner_stats(v_today, v_today - 1);
    RAISE EXCEPTION 'Expected start-after-end error';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%Start date must be on or before end date%' THEN
      RAISE;
    END IF;
  END;

  -- ==========================================================================
  -- PHASE D: average cost on void_delivery + void_purchase replay (TEST 4a)
  -- ==========================================================================
  -- Stock 85 @ Rs 35. Buy 50 @ Rs 45 -> qty 135, avg = (85*35 + 50*45) / 135 = 38.7037
  PERFORM public.save_purchase(
    v_pur2, v_sup_id, v_today, 'Second purchase',
    jsonb_build_array(jsonb_build_object('product_id', v_eggs_id, 'qty', 50, 'unit_cost', 45))
  );
  SELECT s.current_qty, s.average_cost INTO v_qty, v_avg
  FROM public.get_stock_summary() s
  WHERE s.id = v_eggs_id;
  IF v_qty <> 135 OR v_avg <> 38.7037 THEN
    RAISE EXCEPTION 'Test 4 failed: after second purchase qty=%, avg=%', v_qty, v_avg;
  END IF;

  -- Void the 3-day-old delivery (3 eggs at saved cost Rs 35):
  -- qty 138, avg = (135*38.7037 + 3*35) / 138 = 38.6232
  PERFORM public.void_delivery(v_d_old, 'Backdated delivery was wrong');
  SELECT s.current_qty, s.average_cost INTO v_qty, v_avg
  FROM public.get_stock_summary() s
  WHERE s.id = v_eggs_id;
  IF v_qty <> 138 OR v_avg <> 38.6232 THEN
    RAISE EXCEPTION 'Test 4 failed: void_delivery did not recalc avg cost (qty=%, avg=%, expected 138 / 38.6232)', v_qty, v_avg;
  END IF;

  -- Void the second purchase: replay removes the 50 @ Rs 45 and keeps the returned 3 eggs @ Rs 35
  -- -> qty 88, avg Rs 35.0000
  PERFORM public.void_purchase(v_pur2, 'Wrong purchase entry');
  SELECT s.current_qty, s.average_cost INTO v_qty, v_avg
  FROM public.get_stock_summary() s
  WHERE s.id = v_eggs_id;
  IF v_qty <> 88 OR v_avg <> 35.0000 THEN
    RAISE EXCEPTION 'Test 4 failed: void_purchase replay wrong (qty=%, avg=%, expected 88 / 35.0000)', v_qty, v_avg;
  END IF;

  -- ==========================================================================
  -- PHASE E: overdue rule (TEST 4b)
  -- ==========================================================================
  INSERT INTO public.customers (id, name, type, opening_balance, active)
  VALUES
    (v_cust_recent, 'Recent Shop', 'shop', 0.00, true),
    (v_cust_fifo, 'FIFO Shop', 'shop', 0.00, true),
    (v_cust_partial, 'Partial Shop', 'shop', 0.00, true),
    (v_cust_opening, 'Opening Balance Shop', 'shop', 300.00, true);

  -- Recent Shop: one delivery today (Rs 200) -> not overdue
  PERFORM * FROM public.create_delivery(
    v_dt_recent, v_cust_recent, jsonb_build_array(jsonb_build_object('product_id', v_eggs_id, 'qty', 5))
  );
  -- FIFO Shop: old delivery (Rs 200, 20 days ago) + new delivery (Rs 200, 2 days ago) + payment Rs 200
  PERFORM * FROM public.create_delivery(
    v_dt_fifo_old, v_cust_fifo, jsonb_build_array(jsonb_build_object('product_id', v_eggs_id, 'qty', 5))
  );
  PERFORM * FROM public.create_delivery(
    v_dt_fifo_new, v_cust_fifo, jsonb_build_array(jsonb_build_object('product_id', v_eggs_id, 'qty', 5))
  );
  -- Partial Shop: one delivery (Rs 200, 10 days ago) + part payment Rs 50 -> Rs 150 overdue
  PERFORM * FROM public.create_delivery(
    v_dt_partial, v_cust_partial, jsonb_build_array(jsonb_build_object('product_id', v_eggs_id, 'qty', 5))
  );

  RESET ROLE;
  UPDATE public.deliveries SET delivered_at = now() - interval '20 days' WHERE id = v_dt_fifo_old;
  UPDATE public.deliveries SET delivered_at = now() - interval '2 days' WHERE id = v_dt_fifo_new;
  UPDATE public.deliveries SET delivered_at = now() - interval '10 days' WHERE id = v_dt_partial;
  UPDATE public.customers SET created_at = now() - interval '15 days' WHERE id = v_cust_opening;
  SET LOCAL ROLE authenticated;

  PERFORM * FROM public.create_payment(gen_random_uuid(), v_cust_fifo, 200.00, 'cash');
  PERFORM * FROM public.create_payment(gen_random_uuid(), v_cust_partial, 50.00, 'cash');

  v_stats := public.get_owner_stats(v_today, v_today);

  -- Expected overdue: Opening Balance Shop (15 days, Rs 300) then Partial Shop (10 days, Rs 150).
  -- FIFO Shop is NOT overdue: the Rs 200 payment cleared the 20-day-old delivery first.
  -- Recent Shop is NOT overdue: its only delivery is 0 days old.
  IF jsonb_array_length(v_stats->'overdue_shops') <> 2 THEN
    RAISE EXCEPTION 'Test 4 overdue count mismatch: %', v_stats->'overdue_shops';
  END IF;
  IF (v_stats->'overdue_shops'->0->>'name') <> 'Opening Balance Shop'
     OR (v_stats->'overdue_shops'->0->>'days_overdue')::int <> 15
     OR (v_stats->'overdue_shops'->0->>'balance')::numeric <> 300.00
     OR (v_stats->'overdue_shops'->1->>'name') <> 'Partial Shop'
     OR (v_stats->'overdue_shops'->1->>'days_overdue')::int <> 10
     OR (v_stats->'overdue_shops'->1->>'balance')::numeric <> 150.00 THEN
    RAISE EXCEPTION 'Test 4 overdue order/values mismatch: %', v_stats->'overdue_shops';
  END IF;

  -- ==========================================================================
  -- TEST 5: delivery role is blocked from stats and payments (RLS / RPC guard)
  -- ==========================================================================
  PERFORM set_config('request.jwt.claim.sub', v_delivery_id::text, true);

  BEGIN
    PERFORM public.get_owner_stats(v_today, v_today);
    RAISE EXCEPTION 'Delivery called get_owner_stats!';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    NULL;
  END;

  SELECT COUNT(*) INTO v_cnt FROM public.payments;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'Delivery read % payment rows!', v_cnt;
  END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.product_costs;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'Delivery read % product cost rows!', v_cnt;
  END IF;

  RAISE NOTICE 'ALL STEP 5 DB TESTS PASSED';
END $$;

ROLLBACK;
