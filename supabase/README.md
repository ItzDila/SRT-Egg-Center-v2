# Supabase Setup — Step 1

## 1. Disable Public Sign-Ups
1. Open your Supabase Dashboard → **Authentication** → **Sign In / Providers** (or **Auth Settings**).
2. Turn **OFF** **Allow new users to sign up**.
3. Save changes. From now on, only users you create in **Authentication → Users → Add user** can log in.

## 2. Run Migration `0001_profiles_and_rls.sql`
Run the contents of `supabase/migrations/0001_profiles_and_rls.sql` in the Supabase **SQL Editor** (or via `supabase db push`).

## 3. Create Users and Set the First Owner
1. In **Authentication → Users**, click **Add user → Create new user**.
   - Enter the owner's email and password, and check **Auto Confirm User**.
2. In **SQL Editor**, run:
```sql
INSERT INTO public.profiles (id, full_name, role, active)
SELECT id, 'Owner Name', 'owner', true
FROM auth.users
WHERE email = 'owner@example.com'
ON CONFLICT (id) DO UPDATE
  SET full_name = EXCLUDED.full_name,
      role = 'owner',
      active = true;
```
3. Create a delivery user in **Authentication → Users** (Auto Confirm User), then add their profile:
```sql
INSERT INTO public.profiles (id, full_name, role, active)
SELECT id, 'Driver Name', 'delivery', true
FROM auth.users
WHERE email = 'driver@example.com'
ON CONFLICT (id) DO UPDATE
  SET full_name = EXCLUDED.full_name,
      role = 'delivery',
      active = true;
```

## 4. Verify Test 3 (Delivery Cannot Change Role via API)
Run this in the Supabase SQL Editor to simulate a logged-in `delivery` user attempting a direct API `UPDATE` on `profiles`:
```sql
BEGIN;
  SET LOCAL ROLE authenticated;
  SELECT set_config('request.jwt.claim.sub', '<DELIVERY_USER_UUID>', true);
  SELECT set_config('request.jwt.claim.role', 'authenticated', true);

  -- Expected: 0 rows updated / permission denied (42501)
  UPDATE public.profiles
  SET role = 'owner'
  WHERE id = '<DELIVERY_USER_UUID>';
ROLLBACK;
```
