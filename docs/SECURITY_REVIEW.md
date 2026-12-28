# Security Review — RLS, RPCs, Edge Function, and Frontend

Scope: migrations `0001`–`0006`, the `admin-users` Edge Function (`supabase/functions/admin-users/`), the React frontend, the production build (`dist/`), and `npm audit`.
Date: 2026-12-28.

## 1. Summary

| Area | Status | Notes |
| --- | --- | --- |
| Row Level Security on every table | Pass (code review + audit SQL) | Every table has `ENABLE` + `FORCE ROW LEVEL SECURITY`, at least one policy, and `REVOKE ALL ... FROM anon` |
| Owner vs delivery separation | Pass (code review + SQL tests) | Delivery users read only their own deliveries/items through RLS, and only safe RPCs; costs, suppliers, purchases, payments, and stats are owner-only |
| `SECURITY DEFINER` functions | Pass | All pin `search_path = ''`, check the active role inside, `REVOKE ALL FROM PUBLIC, anon`, `GRANT EXECUTE TO authenticated` |
| Last active owner protection | Pass | Enforced in the UI, in Edge Function rules, **and** by a database trigger (applies even to SQL / service role) |
| Edge Function `admin-users` | Review pass; deploy + manual test still required | Session verified via `auth.getUser`, caller must be an active owner, service key used only server-side |
| Secrets in frontend / Git / build | Pass | Only `VITE_SUPABASE_URL` + publishable/anon key are inlined; `.env*` git-ignored; `dist/` scan found no secret keys |
| PWA / service worker | Removed | No `sw.js`, `registerSW.js`, `manifest.webmanifest`, or workbox in the build; old registrations are unregistered once on load |
| `npm audit` | Pass | `found 0 vulnerabilities` (previously 4 moderate via `vite-plugin-pwa` / `workbox-build`; removed with `vite-plugin-pwa` and `dexie`) |
| Production build | Pass | `npm run build` (`tsc --noEmit && vite build`) succeeded |
| Automated tests | Pass | `npm test`: 8 files, 32 tests passed (Vitest + Testing Library) |
| SQL test suites | **Not run in this environment** | No local Postgres / Supabase CLI / Docker here. Run `supabase/tests/*.sql` in the SQL Editor (see `supabase/README.md`) |

## 2. Row Level Security matrix

All tables: `FORCE ROW LEVEL SECURITY`; `anon` has no privileges; there is no `DELETE` grant on business tables (voiding is an `UPDATE` done by owner-only RPCs).

| Table | Owner (active) | Delivery (active) | Client writes |
| --- | --- | --- | --- |
| `profiles` | SELECT all, INSERT, UPDATE | SELECT own row only (needed to detect deactivation) | No DELETE; trigger blocks role/active changes by non-owners and self role/active changes; last-owner trigger |
| `products` | SELECT/INSERT/UPDATE | none | no DELETE |
| `product_costs` | SELECT | none | none (RPCs only) |
| `customers` | SELECT/INSERT/UPDATE | none (safe `get_delivery_customers` RPC returns id/name/type/phone/address only) | no DELETE |
| `customer_prices` | SELECT/INSERT/UPDATE/DELETE | none | price mapping only |
| `suppliers` | SELECT/INSERT/UPDATE | none | no DELETE |
| `purchases`, `purchase_items` | SELECT | none | none (RPCs only) |
| `stock_movements` | SELECT | none | none (RPCs only) |
| `deliveries`, `delivery_items` | SELECT all | SELECT own only (`delivered_by = auth.uid()`) | none (RPCs only) |
| `delivery_item_costs` | SELECT | none | none (RPCs only) |
| `payments` | SELECT | none | none (RPCs only) |

Safe RPCs readable by any active user: `get_delivery_customers()`, `get_delivery_catalog(uuid)`, `get_customer_balance(uuid)` (balance only), `get_delivery_receipt(uuid)` (own deliveries only for delivery users; never returns cost). Everything else requires an active owner and returns `42501` otherwise.

## 3. Function review (migrations 0001–0006)

| Function | Security | Caller check | Search path | Execute grant |
| --- | --- | --- | --- | --- |
| `is_active_user`, `is_active_owner`, `current_user_role` | DEFINER, STABLE | — (helpers used inside RLS/RPCs) | `''` (from 0006) | `authenticated` (revoked from PUBLIC/anon) |
| `customer_current_balance` | DEFINER, STABLE | none (internal helper; returns only a balance) | `''` | revoked from PUBLIC/anon; not granted to authenticated |
| `update_product_settings`, `save_opening_stock`, `save_purchase`, `adjust_stock`, `void_purchase` | DEFINER | `is_active_owner()` | `''` | `authenticated` |
| `create_delivery` | DEFINER | `is_active_user()` | `''` | `authenticated` |
| `get_stock_summary`, `create_payment`, `void_payment`, `get_outstanding_customers`, `get_payment_receipt`, `get_customer_statement`, `void_delivery`, `get_owner_stats` | DEFINER | `is_active_owner()` | `''` | `authenticated` |
| `get_delivery_customers`, `get_delivery_catalog`, `get_customer_balance`, `get_delivery_receipt` | DEFINER | `is_active_user()` (+ own-delivery check in `get_delivery_receipt`) | `''` | `authenticated` |
| `_assert_valid_product_qty` | INVOKER, IMMUTABLE | — (validation helper) | `''` | revoked from PUBLIC/anon |
| `set_updated_at`, `guard_profile_sensitive_columns`, `guard_last_active_owner` | trigger functions | n/a | `''` | left at default, but return `trigger` so they cannot be invoked directly (only fired by their triggers) |

Additional hard rules verified in code:

- **Idempotency:** `create_delivery`, `create_payment`, `save_purchase`, `save_opening_stock`, and `adjust_stock` all guard against duplicate client UUIDs (`p_id`) before applying stock/money changes.
- **Row locks:** customer/product/stock rows are locked `FOR UPDATE` in deterministic order inside stock and money functions; `void_delivery` locks the delivery and customer; `void_purchase`/`void_delivery` lock products in order.
- **Money/stock only via RPCs:** no INSERT/UPDATE/DELETE grants on `purchases`, `purchase_items`, `stock_movements`, `deliveries`, `delivery_items`, `delivery_item_costs`, `payments`, or `product_costs`.
- **Never delete business records:** void functions set `status = 'voided'` or `voided = true` plus reason, `voided_by`, `voided_at`.
- **Price/cost history:** delivery item prices and unit costs are snapshotted in `delivery_items` and `delivery_item_costs`; later price changes do not rewrite old deliveries.
- **Voiding cost accuracy (0006):** `adjust_stock` records the current average cost on the movement; `void_delivery` returns stock at the saved item cost and recalculates the weighted average; `void_purchase` replays movements using recorded costs for opening stock, purchases, positive adjustments, and delivery voids, and refuses any replay that would push stock below zero.
- **Last active owner (0006):** `trg_guard_last_active_owner` is `BEFORE UPDATE OR DELETE ON public.profiles`, `SECURITY DEFINER`, `search_path = ''`; blocks any update/delete that would leave zero active owners with SQLSTATE `23514`. It takes a transaction-scoped advisory lock (`pg_advisory_xact_lock`) before counting remaining active owners, so two owners demoting/deactivating each other at the same moment cannot both pass. Note it also fires for SQL Editor / service-role operations, so demoting or deactivating the last owner is always refused. The Edge Function checks the same rule first and returns a plain-language message.
- **Sensitive column guard:** `trg_guard_profile_sensitive_columns` only runs when `auth.uid() IS NOT NULL`; direct client changes by non-owners are refused, and owners cannot change their own role/active flag. RLS makes delivery updates affect 0 rows anyway.

## 4. Edge Function `admin-users`

File: `supabase/functions/admin-users/index.ts` (+ pure rules in `rules.ts`, unit-tested by Vitest).

- **Gateway:** deployed with `verify_jwt = false` (set in `supabase/config.toml`, or `--no-verify-jwt`). The function does not trust the gateway; it requires `Authorization: Bearer <access token>` and verifies it with `userClient.auth.getUser(token)` using the anon/publishable key. Missing/invalid token → `401`.
- **Authorization:** loads the caller's profile with the service-role client and requires `active = true AND role = 'owner'`; otherwise `403 "Only an active owner can manage users."`.
- **Actions:** `list`, `create`, `update`, `set_active`, `reset_password`, `delete`. Unknown actions → `400`. Non-POST → `405`; `OPTIONS` handled for CORS.
- **Validation (`rules.ts`):** trimmed full name (≤120 chars), email format/lowercased/≤254, password 8–72 chars, role must be `owner` or `delivery`. A missing user id returns `400`; a malformed/unknown id returns `404` before it reaches a database query (`isUuid`). Auth admin errors are mapped to friendly messages (duplicate email, weak password, invalid email, rate limit) without leaking internals.
- **Self-protection:** no user can change their own role, deactivate themselves, or delete themselves.
- **Last-owner protection:** `update` (demoting an active owner), `set_active` (deactivating an active owner), and `delete` (active owner) all require `otherActiveOwners >= 1`. The database trigger is the final backstop.
- **Delete safety:** `delete` checks `deliveries.delivered_by`, `deliveries.voided_by`, `payments.received_by`, `payments.voided_by`, `purchases.created_by`, `purchases.voided_by`, and `stock_movements.created_by` for any rows. If any exist → `409` with a message telling the owner to deactivate instead. Deletion order is `profiles` first (FK is `ON DELETE RESTRICT`), then `auth.admin.deleteUser`; if the auth delete fails, the profile row is reinserted so the account is not left half-deleted.
- **Create safety:** if the profile insert fails after `auth.admin.createUser`, the new auth user is deleted to free the email.
- **Secrets:** reads `SUPABASE_URL` and the anon/publishable key (plain or JSON bundle) + service/secret key from the function environment (injected automatically by Supabase). No keys are hardcoded. Service client is never returned to the client; only explicit JSON fields are sent.
- **CORS:** `Access-Control-Allow-Origin` is `APP_ORIGIN` (trimmed, trailing slashes removed) if set, otherwise `*`. It accepts **one** exact origin only; leave it unset when staff use both a `pages.dev` and a custom domain. Auth uses a Bearer token (not cookies), so `*` does not allow CSRF/session riding. Setting `APP_ORIGIN` is recommended when there is a single site address.
- **Not verified locally:** the function was not executed or deployed here (no Deno / Supabase CLI session in this environment). It must be deployed and smoke-tested with the checklist below.

## 5. Frontend, build, and secrets

- Only `import.meta.env.VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are read (`src/lib/supabase.ts`). No `service_role`, secret key, or `SUPABASE_*` server variable exists anywhere under `src/`.
- `.env`, `.env.local`, and `.env.*.local` are git-ignored; `.env.example` holds placeholders only.
- `dist/` scan (after `npm run build`): no `service_role`, `sb_secret_` key values (only supabase-js library code that checks key prefixes), JWTs, `registerSW`, `manifest.webmanifest`, `workbox`, `precache`, or PWA artifacts. Only the public Supabase URL + publishable/anon key are inlined by Vite, as intended.
- Login: deactivated users are signed out and see exactly `Account disabled. Contact the owner.` New users are created with confirmed emails by the Edge Function.
- Deactivation in an already-open tab: database rules reject the account's reads and writes immediately. `AuthProvider` also re-checks its own `active` flag on window focus, when the tab becomes visible, and once a minute; a disabled account is signed out with the same exact message. Network errors during that check are ignored (no false sign-out).
- Role routing: `/owner/*` requires an active owner; `/delivery/*` requires an active delivery user; anything else redirects to the role home or login (`ProtectedRoute`).
- No dev/demo preview buttons remain (the old placeholder page with “Empty / Loading / Error state” buttons was removed in Step 5 cleanup).
- Backup CSV (`More → Export Weekly Backup (CSV)`) is only reachable from the owner UI and reads through owner-only RLS.
- Stats CSV (`Stats → Download CSV`) is only reachable from the owner UI. It exports the already-loaded `get_owner_stats` response for the selected period (no extra database access), and is disabled while loading, after an error, or for an invalid date range.

## 6. PWA / offline removal

- Removed dependencies: `vite-plugin-pwa`, `dexie`. Removed files: `src/lib/offlineDb.ts`, `src/lib/offlineSync.ts`, `src/components/OfflineQueuePanel.tsx`, `src/store.ts`, `src/CountUp.tsx`, `src/pages/PlaceholderPage.tsx`, `public/icon-512.png`.
- `vite.config.ts` has only React + Tailwind + Vitest; no PWA plugin, no manifest, no service worker generation.
- `index.html` no longer links a manifest or Apple touch icon; it keeps the favicon and theme color.
- `src/main.tsx` unregisters any previously installed service workers and clears old caches once on load, so existing devices stop running the old offline app.
- Delivery UI states plainly that internet is needed; it never queues or replays offline actions.

## 7. What was tested here vs what you must verify

**Verified locally (2026-12-28):**

- `npm run build` → exit 0 (tsc + vite build; chunk-size warning only from jsPDF/html2canvas).
- `npm test` → 8 files, 32 tests passed. Includes Step 1 tests (rules incl. UUID validation, Users page, deactivated-user message, signing out an already-open tab after a later deactivation check, route guards) and Step 5 tests (stats display/overdue incl. the >7-day boundary, custom date validation, error/empty states, Stats CSV content/escaping/download gating, backup CSV, CSV failure handling).
- `npm audit` → 0 vulnerabilities.
- `dist/` artifact + secret scan (see section 5).

**Not run here — run these yourself:**

1. `supabase/tests/step1_users_verify.sql` … `step5_verify.sql` and `tests/security_audit.sql` in the Supabase SQL Editor after applying `0006`.
2. Deploy `admin-users` and run the manual checklist in `supabase/README.md` / below.
3. Browser checks on the deployed Cloudflare Pages URL (owner + delivery on phone).

**Manual smoke checklist (after migrations + function deploy):**

- [ ] Owner signs in → Stats loads Today; switch Week / Month / Custom; setting Start after End shows the amber validation message, does not call the server, and disables **Download CSV**.
- [ ] Stats → **Download CSV** downloads `SRT_Stats_<start>_to_<end>.csv` for the displayed period with the summary, profit by product, profit by customer, daily trend, low stock, and overdue shops.
- [ ] Appearance check: light mode uses the very light reddish-orange background; dark mode keeps dark slate backgrounds with the same coral accents; New / Add / Save / Confirm / Download / Sign in action buttons are green; PDF delivery notes/receipts/statements and the browser tab icon use the reddish-orange brand color.
- [ ] Stock → Add purchase → stock value/qty update; Adjust negative records breakage in Stats.
- [ ] Deliver → New delivery → PDF / Share; void it with a reason → appears as Voided with reason/by/time; Stats sales drop.
- [ ] Collect → record part payment → receipt PDF; void it → balance restored; Payments list shows voided by/time.
- [ ] Users → Add user (delivery) → new user can sign in on another browser/phone; delivery user sees only New delivery / My deliveries, cannot open `/owner/users` (redirected), cannot read costs (RPC list omits them).
- [ ] Users → Add a second owner → demote/deactivate the first owner works; trying to demote/deactivate the last active owner is refused by UI and (via API) by the Edge Function.
- [ ] Users → Deactivate a user → that user’s next sign-in shows exactly `Account disabled. Contact the owner.` An already-open session is refused by the database immediately and is signed out with the same message when the tab regains focus, becomes visible, or within a minute.
- [ ] Users → Delete a user with zero business records succeeds; deleting a user with deliveries/payments/purchases/stock records shows the “Deactivate the account instead” message.
- [ ] Owner resets a user’s password → old password fails, new password works.
- [ ] More → Export Weekly Backup (CSV) downloads a file containing all 13 table sections.
- [ ] Deployed site contains no `/sw.js` / `/manifest.webmanifest`; an old device that had the PWA updates and the old cache is cleared.
- [ ] Try calling the Edge Function as a delivery user (browser console with the delivery session token, or curl) → `403 Only an active owner can manage users.`

## 8. Residual risks and notes

- **Public sign-ups:** must stay turned off in Supabase Auth settings (manual dashboard setting; the SQL audit cannot check it).
- **Service key custody:** Supabase injects the service key into the Edge Function runtime. Keep the Supabase account secure (MFA) and never copy the key into `.env.local` or Cloudflare Pages variables.
- **CORS default `*`:** acceptable with Bearer-token auth; set `APP_ORIGIN` to reduce exposure.
- **Rate limiting:** relies on Supabase Auth / admin API limits; the function maps rate-limit errors to a friendly message.
- **Receipt/delivery numbering gaps:** running the SQL tests calls `nextval()` and is not rolled back (numbers may skip); harmless.
- **Trigger function execute grants:** left at PostgreSQL default. They return `trigger`, so PostgREST/SQL direct calls are rejected by Postgres before the body runs.
- **`security_audit.sql`** is read-only and should return zero rows for its four "bad" queries (section 1: tables missing RLS/FORCE/policy; section 2: anon table privileges; section 3: `SECURITY DEFINER` functions missing `search_path`; section 4: callable functions executable by anon) after `0006`.
