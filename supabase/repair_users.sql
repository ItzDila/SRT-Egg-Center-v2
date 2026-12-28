-- Repair user/profile mismatches for SRT Egg Center.
-- Run in Supabase SQL Editor after migrations 0001-0007.
-- Safe to re-run. Missing profiles are created as inactive delivery accounts
-- so they appear in the owner Users screen without granting sign-in access.

BEGIN;

DO $repair_check$
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION 'public.profiles is missing. Run Supabase migrations 0001-0006 first.';
  END IF;
  IF to_regprocedure('public.is_active_owner()') IS NULL THEN
    RAISE EXCEPTION 'public.is_active_owner() is missing. Run Supabase migrations 0001-0007 first.';
  END IF;
END;
$repair_check$;

-- Reconcile Auth accounts that have no app profile. These accounts remain
-- inactive until an owner reviews and activates them in the Users screen.
INSERT INTO public.profiles (id, full_name, role, active)
SELECT
  u.id,
  COALESCE(
    NULLIF(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(btrim(split_part(COALESCE(u.email, ''), '@', 1)), ''),
    'Team member'
  ),
  'delivery',
  false
FROM auth.users AS u
LEFT JOIN public.profiles AS p ON p.id = u.id
WHERE p.id IS NULL
ON CONFLICT (id) DO NOTHING;

-- Keep profile access rules in place if they were removed during database changes.
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;

DO $repair_policies$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'profiles'
      AND policyname = 'profiles_select_own_or_owner'
  ) THEN
    CREATE POLICY "profiles_select_own_or_owner"
      ON public.profiles FOR SELECT TO authenticated
      USING (id = auth.uid() OR public.is_active_owner());
  END IF;

  DROP POLICY IF EXISTS "profiles_insert_owner_only" ON public.profiles;
  DROP POLICY IF EXISTS "profiles_update_owner_only" ON public.profiles;
END;
$repair_policies$;

REVOKE ALL ON TABLE public.profiles FROM anon;
REVOKE ALL ON TABLE public.profiles FROM authenticated, service_role;
GRANT SELECT ON TABLE public.profiles TO authenticated, service_role;

COMMIT;

-- Review account/profile alignment. Newly repaired rows are marked for review.
SELECT
  u.id,
  u.email,
  p.full_name,
  p.role,
  p.active,
  (p.active = false AND p.role = 'delivery') AS review_before_activation,
  p.created_at AS profile_created_at
FROM auth.users AS u
JOIN public.profiles AS p ON p.id = u.id
ORDER BY p.active DESC, p.role, lower(COALESCE(u.email, ''));

-- Website account management also requires the admin-users Edge Function:
-- npx supabase functions deploy admin-users
