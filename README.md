# SRT Egg Center

Egg and oil delivery business app for a small wholesale shop in Sri Lanka.

- **Owner:** Stats (with CSV download), Deliver, Collect, Stock, Suppliers, Customers, Users, void records, weekly CSV backup.
- **Delivery:** creates deliveries and sees / re-downloads their own delivery notes. They never see costs, profit, suppliers, purchases, or payments.

Built with React 19, TypeScript (strict), Vite, Tailwind CSS v4, React Router, lucide-react, and Supabase (Postgres + Auth + RLS + RPCs + one Edge Function). Money is in LKR, dates follow Asia/Colombo. This is a normal web app — **not a PWA**; it has no offline mode (old service workers are unregistered on first load).

## Local development

Needs Node.js 22 or newer.

```bash
npm install
cp .env.example .env.local     # Windows: copy .env.example .env.local
npm run dev
```

`.env.local` needs:

| Variable | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | Publishable key (`sb_publishable_...`) or legacy anon key — never a secret / `service_role` key |

## Scripts

```bash
npm run dev        # local development server
npm run build      # type-check (tsc --noEmit) + production build into dist/
npm run preview    # serve the production build locally
npm test           # Vitest + Testing Library test suite
npm audit          # dependency vulnerability check
```

## Database and first-time setup

Follow **[supabase/README.md](supabase/README.md)**. In short:

1. Run migrations `0001` → `0007` in order in the Supabase SQL Editor (or with the Supabase CLI).
2. Create the first owner login + profile.
3. Deploy the `admin-users` Edge Function (used by the owner's **Users** screen).
4. Run the verification SQL files in `supabase/tests/`.

## Deploying

See **[docs/DEPLOY_CLOUDFLARE.md](docs/DEPLOY_CLOUDFLARE.md)** for Cloudflare Pages. Build command `npm run build`, output directory `dist`, plus the two `VITE_` environment variables above.

## Documentation

- [docs/OWNER_GUIDE.md](docs/OWNER_GUIDE.md) — one-page guide for the owner
- [docs/DELIVERY_GUIDE.md](docs/DELIVERY_GUIDE.md) — one-page guide for delivery staff
- [docs/DEPLOY_CLOUDFLARE.md](docs/DEPLOY_CLOUDFLARE.md) — Cloudflare Pages + Edge Function deployment
- [docs/SECURITY_REVIEW.md](docs/SECURITY_REVIEW.md) — RLS, RPC, and Edge Function security notes
- [supabase/README.md](supabase/README.md) — database setup, Edge Function, verification tests
- [supabase/cleanup_test_data.sql](supabase/cleanup_test_data.sql) — safe, review-first test-data cleanup

## Project layout

```
src/
  components/   shared UI (modals, page states, protected routes)
  context/      auth, theme, feedback (alerts/confirm)
  layouts/      owner (sidebar + bottom nav) and delivery shells
  lib/          Supabase client, RPC wrappers, PDFs, backup and Stats CSV exports, users API
  pages/        login, deliveries, owner pages (Stats, Stock, Collect, Users, ...)
  test/         Vitest + Testing Library tests
supabase/
  migrations/   0001 ... 0007 (append-only; never edit an applied migration)
  functions/    admin-users Edge Function (owner-only user management)
  tests/        transactional SQL verification scripts (roll back after running)
  README.md     setup + deploy + verification steps
```

## Notes

- Never push secrets. Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` belong in the frontend; the Edge Function's service key is injected by Supabase on the server.
- Business records are never deleted: deliveries, payments, and purchases are voided with a reason, user, and time. Accounts with history are deactivated; permanent delete is only for accounts with zero business records.
