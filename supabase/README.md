# Supabase Setup — SRT Egg Center

Everything in the database is protected with Row Level Security (RLS). Business mutations (stock, deliveries, payments, voids) happen only through `SECURITY DEFINER` functions that lock rows and check the caller's active role. All dates use `Asia/Colombo`.

## 0. One-time project settings

1. Supabase Dashboard → **Authentication → Sign In / Providers** (or **Auth Settings**).
2. Turn **OFF** **Allow new users to sign up** and save. Only accounts created by the owner (or by you in the dashboard) can sign in.
3. Keep the **service_role / secret key** private. It never goes into the frontend or any `VITE_` variable — Supabase provides it to Edge Functions automatically.

## 1. Run the migrations (in order)

The numbered files in [`migrations/`](migrations/) are the source of truth. Run each **once**, in order, in the Supabase **SQL Editor** (or with the Supabase CLI):

| File | What it adds |
| --- | --- |
| `0001_profiles_and_rls.sql` | `profiles`, helper functions, RLS, sensitive-column guard trigger |
| `0002_master_data_and_stock.sql` | products, customers, prices, suppliers, purchases, stock movements, costs, owner RPCs, delivery read RPCs |
| `0003_deliveries.sql` | deliveries, delivery items, saved item costs, `create_delivery`, `void_delivery`, delivery receipt |
| `0004_collections.sql` | payments, receipt numbers, balance, payment + statement RPCs, void-delivery paid guard |
| `0005_stats.sql` | `get_owner_stats` |
| `0006_step5_and_fixes.sql` | hardening + fixes (see below) |
| `0007_admin_user_mutations.sql` | legacy profile schema repair + transaction-safe user mutation RPC |
| `0008_catalog_products_backfill.sql` | restores Eggs, Palm Oil, and Coconut Oil if missing, reactivates matching inactive rows, and adds missing zero-cost records without setting prices or stock |

**Already ran some of these?** Only run what is missing:

- Ran `0001`–`0005` already → run `0006_step5_and_fixes.sql`, then `0007_admin_user_mutations.sql` and `0008_catalog_products_backfill.sql`.
- Ran through `0006` already → run `0007_admin_user_mutations.sql`, then `0008_catalog_products_backfill.sql`.
- Ran `setup_step1_upload.sql` and `setup_step2_upload.sql` only → run **`setup_step3_to_5_upload.sql`** (a single paste containing migrations 0003, 0004, 0005, and 0006), then run `0007_admin_user_mutations.sql` and `0008_catalog_products_backfill.sql`, and verify your existing owner in step 2 (do not create a second owner).
- Ran everything through 0005 before → run `0006_step5_and_fixes.sql`, then `0007_admin_user_mutations.sql` and `0008_catalog_products_backfill.sql`.

> The `setup_step*_upload.sql` files are convenience one-paste bundles. Do not edit applied migrations — always add a new numbered file.

### What `0006_step5_and_fixes.sql` changes

1. Re-creates the Step 1 helper/trigger functions with `search_path = ''`.
2. Adds a database trigger that blocks demoting, deactivating, or deleting the **last active owner** (even from SQL / the service role).
3. `adjust_stock` saves the current average cost on the adjustment movement (used for breakage loss value and cost replay).
4. `void_delivery` returns stock at the cost saved on the delivery and recalculates the moving-average cost.
5. `void_purchase` replay understands saved costs for inbound adjustments and delivery voids.
6. `get_owner_stats`: validates the date range, values breakage at the saved movement cost, fixes the by-product breakdown (voided and out-of-range deliveries are excluded), and returns **overdue shops** using this rule:
   - a shop is overdue when its balance is > 0 **and** its oldest unpaid debt is more than **7 days** old (Asia/Colombo calendar days);
   - payments are applied to the **oldest debt first** (FIFO);
   - the **opening balance** is the oldest debt, dated from the day the customer was added; a negative opening balance counts as credit;
   - returns at most 10 shops, sorted by days overdue (desc), balance (desc), name.

## 2. Create (or check) the first owner

If you already have an active owner (for example `ranil@srt.lk` from the older `setup_step1_upload.sql`), skip creating a login and just run the check query below. Otherwise, create the first owner directly in the dashboard — the last-owner trigger prevents removing the only active owner later:

1. **Authentication → Users → Add user → Create new user**: enter the owner's email and password, check **Auto Confirm User**.
2. In **SQL Editor**, run (replace the email and name; for the old setup file the existing owner is `ranil@srt.lk`):

```sql
INSERT INTO public.profiles (id, full_name, role, active)
SELECT id, 'Owner Name', 'owner', true
FROM auth.users
WHERE lower(email) = 'owner@example.com'
ON CONFLICT (id) DO UPDATE
  SET full_name = EXCLUDED.full_name,
      role = 'owner',
      active = true;

-- Check it
SELECT p.id, u.email, p.full_name, p.role, p.active
FROM public.profiles p
JOIN auth.users u ON u.id = p.id
ORDER BY u.email;
```

From now on, add and manage all other users in the app: **Users** screen (desktop sidebar or **More → Users**).

### Repair user records

Run [`check_users_setup.sql`](check_users_setup.sql) first for a read-only inspection of profile columns, the old `on_auth_user_created` trigger, `handle_new_user()`, `is_owner()`, profile policies, and grants. After migrations `0001`–`0008`, run [`repair_users.sql`](repair_users.sql) if Auth users are missing from the app Users screen. It creates a profile for each unmatched Auth login as an **inactive delivery user**, so it is visible to the owner without gaining access. Review the email and name, then activate it or change its role from the website. If a missing profile belongs to the owner, set that verified account to owner before signing in:

```sql
UPDATE public.profiles AS p
SET full_name = 'Owner Name', role = 'owner', active = true
FROM auth.users AS u
WHERE u.id = p.id
  AND lower(u.email) = lower('owner@example.com');
```

Replace the example name and email with the verified owner account. Confirm the update affected exactly one row.

The SQL repair only reconciles database rows. Creating logins, resetting passwords, and managing users from the website also requires the `admin-users` Edge Function in step 3.

> Upgrading from the older `setup_step1_upload.sql` + `setup_step2_upload.sql`? The existing owner is `ranil@srt.lk` and the delivery user is `emp@srt.lk`. Check them with the SELECT above; the `ON CONFLICT` update in step 2 is safe to re-run on the same owner.

## 3. Deploy the `admin-users` Edge Function (needed for the Users screen)

The Users screen calls the `admin-users` function, which creates logins, changes roles, resets passwords, deactivates, and deletes users. The function verifies the caller's session itself, checks that the caller is an **active owner**, and uses the service key only on the server. Profile writes use `public.admin_manage_profile`, which serializes owner safety checks and blocks direct profile writes from app roles.

One-time deploy with the Supabase CLI (no Docker needed):

```bash
npx supabase login
npx supabase link --project-ref YOUR-PROJECT-REF
npx supabase functions deploy admin-users
```

- `supabase/config.toml` in this repo already sets `verify_jwt = false` for this function (the function checks the JWT itself with `auth.getUser`, so it can return plain error messages). If you prefer the flag: `npx supabase functions deploy admin-users --no-verify-jwt`.
- **No manual secrets are required.** Supabase automatically provides `SUPABASE_URL`, `SUPABASE_ANON_KEY` (or `SUPABASE_PUBLISHABLE_KEY`) and `SUPABASE_SERVICE_ROLE_KEY` (or `SUPABASE_SECRET_KEY`) to Edge Functions.
- Optional: restrict CORS to **one** exact origin with `npx supabase secrets set APP_ORIGIN=https://your-site.pages.dev` (no trailing slash, defaults to `*`; auth is a Bearer token, not a cookie). If staff use both the `pages.dev` URL and a custom domain, leave `APP_ORIGIN` unset. Re-run `npx supabase functions deploy admin-users` only after code changes; secrets take effect without redeploying.
- Without the deploy, opening **Users** cannot list or manage accounts. Run `repair_users.sql` for profile mismatches, then deploy the function to enable website user management.

## 4. Run the verification tests

Paste each file in `tests/` into the SQL Editor and run it. Every test runs inside `BEGIN; ... ROLLBACK;`, so no test data is kept.

Prerequisites: at least one **active owner** and one **active delivery** profile. If you have no delivery user yet, add one via **Users → Add user** (or Authentication → Add user + profile SQL). Also keep the seeded products (`Eggs`, `Coconut oil`, `Palm oil`).

| File | Checks |
| --- | --- |
| `tests/step1_users_verify.sql` | last active owner cannot be demoted/deactivated/deleted (trigger), owner self-change refused, delivery user cannot change own role/active via API |
| `tests/step2_verify.sql` | purchases, weighted average cost, idempotency, adjustments, purchase voids, delivery role blocked from cost/supplier/stock data |
| `tests/step3_verify.sql` | delivery creation, numbering, double-tap idempotency, oversell block, frozen price snapshot, void delivery |
| `tests/step4_verify.sql` | payments, receipts, overpayment/paid-delivery guards, void payment, delivery role blocked from payments |
| `tests/step5_verify.sql` | stats totals + voided exclusion, custom range + by-product/by-customer, start-after-end refusal, breakage loss from saved cost, average-cost recalculation on delivery/purchase voids, FIFO 7-day overdue rule, delivery role blocked from stats/payments/costs |
| `tests/security_audit.sql` | read-only audit of RLS, policies, `SECURITY DEFINER` search paths, and anon/PUBLIC execute grants |

Expected result: no exception and the matching notice (`ALL STEP 1 DB USER-PROTECTION TESTS PASSED`, `ALL STEP 2 DB TESTS PASSED`, `ALL STEP 3 DB TESTS PASSED`, `ALL STEP 4 DB TESTS PASSED`, `ALL STEP 5 DB TESTS PASSED`). `security_audit.sql` is read-only: its three "bad" queries (tables missing RLS/FORCE, `SECURITY DEFINER` functions missing `search_path`, callable functions executable by `anon`) should return **zero rows**, and every table in the informational list should show `rls_enabled = true`, `rls_forced = true`, and at least one policy.

Note: the SQL tests call `nextval()` for delivery and receipt numbers. Those numbers are not rolled back, so after running the tests the next real delivery/receipt number may skip ahead (e.g. `SRT-D-000021`). This is cosmetic and safe.

## 5. Security model at a glance

| Area | Rule |
| --- | --- |
| `profiles` | read own or (owner reads all); insert/update only by active owner; no client DELETE; trigger blocks role/active changes by non-owners and self role/active changes; trigger blocks losing the last active owner |
| Master data (`products`, `customers`, `customer_prices`, `suppliers`) | owner-only RLS; products/customers/suppliers have no DELETE grant; `customer_prices` owner-only all |
| `purchases`, `purchase_items`, `stock_movements`, `product_costs` | owner SELECT only; writes only through owner-checked RPCs; `product_costs` never visible to delivery |
| `deliveries`, `delivery_items` | owner reads all; delivery user reads only their own; delivery creates rows only via `create_delivery`; no client UPDATE/DELETE |
| `delivery_item_costs`, `payments` | owner SELECT only; payment writes only via owner-checked RPCs |
| RPCs | `SECURITY DEFINER`, `SET search_path = ''`, active role check inside, `REVOKE ALL FROM PUBLIC, anon`, `GRANT EXECUTE TO authenticated` |
| Edge Function `admin-users` | verifies caller JWT with anon client, checks profile is active owner, validates input, enforces self-protection + last-owner + no-history delete rules, service key only server-side |
| Frontend env | only `VITE_SUPABASE_URL` + publishable/anon key; no secrets in bundle |

Full notes: [docs/SECURITY_REVIEW.md](../docs/SECURITY_REVIEW.md).

## 6. Test-data cleanup

See [`cleanup_test_data.sql`](cleanup_test_data.sql). Read it first — it starts with read-only inventory queries and a preview block that rolls back. It is **not** run automatically anywhere.

## 7. Troubleshooting

- **“User management is not set up yet”** → the `admin-users` function is not deployed (step 3).
- **“Only an active owner can manage users.” (403)** → the signed-in account is not an active owner in `profiles`; check with the SELECT in step 2.
- **“Your session has expired. Please sign in again.” (401)** → sign out and sign in again.
- **SQL test says “Seed an active owner and an active delivery profile”** → create/activate those two accounts first (step 2 + Users screen or dashboard).
- **`Account disabled. Contact the owner.`** → expected message when a deactivated user tries to sign in. The app signs them out; an already-open tab is signed out at its next check (on focus, tab visible, or within a minute) and the database rejects its reads/writes immediately.
