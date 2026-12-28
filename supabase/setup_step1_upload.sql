-- setup_step1_upload.sql
-- Complete Step 1 SQL file for direct upload/run in Supabase SQL Editor.
-- Prerequisite: Create ranil@srt.lk and emp@srt.lk in Supabase Authentication -> Users (Auto Confirm User checked),
-- and turn OFF "Allow new users to sign up" in Authentication -> Sign In / Providers.

-- ============================================================================
-- PART 1: Profiles table, triggers, security helpers, and RLS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  full_name text NOT NULL CHECK (char_length(trim(full_name)) > 0),
  role text NOT NULL CHECK (role IN ('owner', 'delivery')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
  FROM public.profiles
  WHERE id = auth.uid()
    AND active = true;
$$;

CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_owner()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'owner'
      AND active = true
  );
$$;

REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_active_user() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_active_owner() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_owner() TO authenticated;

CREATE OR REPLACE FUNCTION public.guard_profile_sensitive_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role OR NEW.active IS DISTINCT FROM OLD.active THEN
    IF NOT public.is_active_owner() THEN
      RAISE EXCEPTION 'Only an active owner can change role or active status'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.id = auth.uid() THEN
      RAISE EXCEPTION 'You cannot change your own role or active status'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_sensitive_columns ON public.profiles;
CREATE TRIGGER trg_guard_profile_sensitive_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profile_sensitive_columns();

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select_own_or_owner" ON public.profiles;
CREATE POLICY "profiles_select_own_or_owner"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (
    id = auth.uid()
    OR public.is_active_owner()
  );

DROP POLICY IF EXISTS "profiles_insert_owner_only" ON public.profiles;
CREATE POLICY "profiles_insert_owner_only"
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_active_owner());

DROP POLICY IF EXISTS "profiles_update_owner_only" ON public.profiles;
CREATE POLICY "profiles_update_owner_only"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (public.is_active_owner())
  WITH CHECK (public.is_active_owner());

REVOKE ALL ON TABLE public.profiles FROM anon;
REVOKE ALL ON TABLE public.profiles FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO authenticated;

-- ============================================================================
-- PART 2: Link profiles for ranil@srt.lk (owner) and emp@srt.lk (delivery)
-- ============================================================================

INSERT INTO public.profiles (id, full_name, role, active)
SELECT id, 'Ranil', 'owner', true
FROM auth.users
WHERE lower(email) = 'ranil@srt.lk'
ON CONFLICT (id) DO UPDATE
  SET full_name = EXCLUDED.full_name,
      role = 'owner',
      active = true;

INSERT INTO public.profiles (id, full_name, role, active)
SELECT id, 'Emp', 'delivery', true
FROM auth.users
WHERE lower(email) = 'emp@srt.lk'
ON CONFLICT (id) DO UPDATE
  SET full_name = EXCLUDED.full_name,
      role = 'delivery',
      active = true;

-- Check the result (should return 2 rows: Ranil as owner, Emp as delivery)
SELECT p.id, u.email, p.full_name, p.role, p.active
FROM public.profiles p
JOIN auth.users u ON u.id = p.id
WHERE lower(u.email) IN ('ranil@srt.lk', 'emp@srt.lk')
ORDER BY p.role DESC;
