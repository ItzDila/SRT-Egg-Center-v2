# Cloudflare Pages Deployment

The app is a static single-page React build (not a PWA, no service worker, no offline mode). It needs Node.js 22+ for the build.

## 1. Before you deploy

1. Run the database migrations `0001`–`0007` (or just `0007` if 0001–0006 are already applied) — see [supabase/README.md](../supabase/README.md).
2. Deploy the `admin-users` Edge Function so the **Users** screen works:
   ```bash
   npx supabase login
   npx supabase link --project-ref YOUR-PROJECT-REF
   npx supabase functions deploy admin-users
   ```
3. Make sure `.env`, `.env.local`, and any secret keys are **not** committed (they are already in `.gitignore`).

## 2. Cloudflare Pages

1. Push the repository to GitHub/GitLab (or use **Direct Upload** of the `dist/` folder from `npm run build`).
2. Cloudflare Dashboard → **Workers & Pages → Create → Pages → Connect to Git**.
   - **Framework preset:** none / Vite (either is fine)
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
   - **Node version:** 22 (set `NODE_VERSION=22` if the build image is older)
3. **Settings → Variables and Secrets** (Production and Preview), add:
   - `VITE_SUPABASE_URL` = `https://<project-ref>.supabase.co`
   - `VITE_SUPABASE_ANON_KEY` = your Supabase **Publishable key** (`sb_publishable_...`) or legacy **anon** public key.
   - Never add the `service_role` / secret key or any `SUPABASE_*` server secret here. Only the Edge Function holds the service key (Supabase injects it there).
4. `public/_redirects` (`/* /index.html 200`) is already included, so refreshing deep links like `/owner/stats`, `/owner/users`, or `/delivery/mine` works.
5. Redeploy after adding the variables (Pages only exposes them to builds that run after saving).

## 3. After the first deploy

1. Open the Pages URL, sign in as the owner, and open **Stats**, **Users**, **Stock**, **Collect**, **Deliver**.
2. Open **Users → Add user** and create a delivery login; sign in as that user on a phone and confirm they cannot open `/owner/...` pages.
3. Optional: restrict Edge Function CORS to **one** origin (the address staff actually open):
   ```bash
   npx supabase secrets set APP_ORIGIN=https://YOUR-SITE.pages.dev
   ```
   Use the exact origin with no trailing slash. If staff use both the `pages.dev` URL and a custom domain, leave `APP_ORIGIN` unset (`*`). Auth uses a Bearer token, not cookies.
4. **Service worker cleanup:** earlier versions of this app were a PWA. `src/main.tsx` now unregisters any old service worker and clears old caches once when a browser loads the new version. After deploying, ask staff to open the app once while online and refresh if they still see the old version. New builds contain no `sw.js`, `registerSW.js`, `manifest.webmanifest`, or workbox files — verify `dist/` after `npm run build`.

## 4. Custom domain / HTTPS

Cloudflare Pages provides HTTPS automatically. If you attach a custom domain, use that exact domain in `APP_ORIGIN` (optional, one origin only) or leave `APP_ORIGIN` unset if staff use several addresses. Email links are not used (password sign-in only), so Supabase redirect URLs are not required.

## 5. Local production check

```bash
npm run build
npm run preview
```

`npm run build` runs `tsc --noEmit` first and fails on any type error. The build output goes to `dist/`.
