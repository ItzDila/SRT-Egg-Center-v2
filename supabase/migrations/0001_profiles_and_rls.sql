-- 0001_profiles_and_rls.sql
-- Step 1: Foundation - profiles table, role & active enforcement, RLS, and owner bootstrap helpers.
-- Timezone convention for all business logic: Asia/Colombo.

-- 1. Profiles table linked 1:1 to auth.users
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  full_name text NOT NULL CHECK (char_length(trim(full_name)) > 0),
  role text NOT NULL CHECK (role IN ('owner', 'delivery')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Keep updated_at current automatically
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

-- 2. Security helper functions (SECURITY DEFINER with fixed search_path to avoid RLS recursion)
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

-- Lock down function execution to authenticated users only
REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_active_user() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_active_owner() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_owner() TO authenticated;

-- 3. Defense-in-depth trigger: prevent non-owners (or anyone via client API) from changing their own role or active flag
CREATE OR REPLACE FUNCTION public.guard_profile_sensitive_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Allow privileged SQL/service contexts (auth.uid() IS NULL in SQL Editor / migrations)
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  -- Only an active owner may change role or active status, and an owner cannot demote/deactivate themselves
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

-- 4. Enable Row Level Security
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;

-- Users can read their own profile (even if inactive, so the app can show "Account disabled" and sign them out).
-- Active owners can read all profiles.
CREATE POLICY "profiles_select_own_or_owner"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (
    id = auth.uid()
    OR public.is_active_owner()
  );

-- Only active owners can create profiles
CREATE POLICY "profiles_insert_owner_only"
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_active_owner());

-- Only active owners can update profiles (delivery users are strictly read-only)
CREATE POLICY "profiles_update_owner_only"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (public.is_active_owner())
  WITH CHECK (public.is_active_owner());

-- Never delete business/user records: no DELETE policy is granted.
-- Revoke direct table privileges from anon; authenticated gets SELECT/INSERT/UPDATE gated by RLS.
REVOKE ALL ON TABLE public.profiles FROM anon;
REVOKE ALL ON TABLE public.profiles FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO authenticated;

-- 5. Safe RPC for owner to verify active status or list staff (used in future steps, ready now)
-- Note: All future business tables and RPCs must check public.is_active_user() / public.is_active_owner().
