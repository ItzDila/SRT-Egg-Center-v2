-- cleanup_test_data.sql
-- SRT Egg Center — SAFE, REVIEW-FIRST test-data cleanup. Nothing here runs automatically.
--
-- ============================================================================
-- PART 1 — INVENTORY (read-only, always safe to run)
-- ============================================================================
-- Run these SELECTs first and look at what is really in the database before
-- changing anything.

SELECT 'profiles' AS table_name, count(*) AS rows FROM public.profiles
UNION ALL SELECT 'products', count(*) FROM public.products
UNION ALL SELECT 'customers', count(*) FROM public.customers
UNION ALL SELECT 'suppliers', count(*) FROM public.suppliers
UNION ALL SELECT 'purchases', count(*) FROM public.purchases
UNION ALL SELECT 'stock_movements', count(*) FROM public.stock_movements
UNION ALL SELECT 'deliveries', count(*) FROM public.deliveries
UNION ALL SELECT 'payments', count(*) FROM public.payments;

SELECT p.full_name, p.role, p.active, u.email, p.created_at
FROM public.profiles p
LEFT JOIN auth.users u ON u.id = p.id
ORDER BY p.role DESC, p.created_at ASC;

SELECT name, active, created_at FROM public.customers ORDER BY created_at;
SELECT name, active, created_at FROM public.suppliers ORDER BY created_at;
SELECT delivery_number, status, total, delivered_at FROM public.deliveries ORDER BY delivered_at DESC LIMIT 20;
SELECT receipt_number, status, amount, paid_at FROM public.payments ORDER BY paid_at DESC LIMIT 20;

-- ============================================================================
-- PART 2 — CHOOSE THE RIGHT REMOVAL PATH
-- ============================================================================
--
-- OPTION A — YOU HAVE REAL BUSINESS DATA (normal case)
--   Do NOT delete business records and do NOT run Part 3.
--   1. Wrong/test deliveries, payments, and purchases: open the app and VOID them
--      with a clear reason ("Test entry"). Voided rows stay for your audit trail
--      and are excluded from Stats.
--   2. Test stock quantities: Stock -> Adjust with a reason (e.g. "Remove test stock").
--   3. Test/old users: More -> Users -> Deactivate (keeps history). Delete is
--      only possible when the account has zero business records.
--   4. Test customers/suppliers: there is no delete button in the app because
--      records must stay linked. Tap Deactivate on the customer/supplier so it no
--      longer appears in delivery / purchase pickers ("Show inactive" reveals it
--      again if needed).
--
-- OPTION B — THE DATABASE CONTAINS ONLY TEST DATA (fresh setup / trial run)
--   Use Part 3 below. It clears ALL business rows (deliveries, payments,
--   purchases, stock movements, customers, suppliers, custom prices) and resets
--   average costs and receipt/delivery numbering. It keeps products and user
--   profiles.
--
--   BEFORE YOU RUN IT:
--     a) Take a backup: More -> Export Weekly Backup (CSV).
--     b) Run Part 3 exactly as it is first. It stops at the confirmation guard
--        and changes nothing.
--     c) Optional dry run: uncomment only the "SET LOCAL srt.confirm_test_data_reset ..."
--        line, keep ROLLBACK;, and run Part 3. It performs the deletes and rolls
--        everything back. Check the final counts (all 0).
--     d) If you are sure, make TWO edits:
--          1. Keep the "SET LOCAL srt.confirm_test_data_reset ..." line uncommented.
--          2. Change the final ROLLBACK; to COMMIT;
--        Then run Part 3 once more.
--     e) Delete any unneeded logins in More -> Users (the app refuses to delete
--        the last active owner or yourself).
--
-- ============================================================================
-- PART 3 — FULL TEST-DATA RESET (preview by default; only runs when you edit it)
-- ============================================================================

BEGIN;

-- The reset refuses to delete anything unless this flag is set inside the same transaction.
-- To confirm, uncomment the next line (after reading Part 2):
-- SET LOCAL srt.confirm_test_data_reset = 'YES-DELETE-ALL-TEST-DATA';

DO $$
BEGIN
  IF COALESCE(current_setting('srt.confirm_test_data_reset', true), '') <> 'YES-DELETE-ALL-TEST-DATA' THEN
    RAISE EXCEPTION 'Cleanup NOT confirmed. Nothing was deleted. Read cleanup_test_data.sql, then uncomment the SET LOCAL confirmation line and change ROLLBACK to COMMIT.';
  END IF;
END $$;

-- Delete in dependency order (children before parents)
DELETE FROM public.payments;
DELETE FROM public.delivery_item_costs;
DELETE FROM public.delivery_items;
DELETE FROM public.deliveries;
DELETE FROM public.purchase_items;
DELETE FROM public.purchases;
DELETE FROM public.stock_movements;
DELETE FROM public.customer_prices;
DELETE FROM public.customers;
DELETE FROM public.suppliers;

-- Reset average costs and numbering
UPDATE public.product_costs
SET average_cost = 0,
    updated_at = now();

SELECT setval('public.delivery_number_seq', 1, false);
SELECT setval('public.payment_number_seq', 1, false);

-- Final sanity check inside the transaction (should all be 0)
SELECT 'deliveries_remaining' AS check_name, count(*) AS rows FROM public.deliveries
UNION ALL SELECT 'payments_remaining', count(*) FROM public.payments
UNION ALL SELECT 'purchases_remaining', count(*) FROM public.purchases
UNION ALL SELECT 'stock_movements_remaining', count(*) FROM public.stock_movements
UNION ALL SELECT 'customers_remaining', count(*) FROM public.customers
UNION ALL SELECT 'suppliers_remaining', count(*) FROM public.suppliers;

-- PREVIEW ENDS HERE: nothing is kept. Change to COMMIT; only after confirming.
ROLLBACK;
