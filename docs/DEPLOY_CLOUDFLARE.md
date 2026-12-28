# Cloudflare Pages Deployment

1. Push the repository to GitHub/GitLab (ensure `.env` and `.env.local` are not committed).
2. In **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**:
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
3. Under **Settings → Environment variables** (Production & Preview), add:
   - `VITE_SUPABASE_URL` = your Supabase Project URL
   - `VITE_SUPABASE_ANON_KEY` = your Supabase **anon** public key *(never `service_role`)*
4. `public/_redirects` (`/* /index.html 200`) is already included so refreshing any route (`/owner/stats`, `/delivery/mine`, etc.) works cleanly.
