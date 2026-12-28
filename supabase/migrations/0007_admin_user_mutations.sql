-- 0007_admin_user_mutations.sql
-- Harden user administration and repair profiles created by older setup scripts.
-- Additive migration: do not edit migrations 0001-0006.

BEGIN;

-- Older profile tables may predate the timestamps used by the current app.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS created_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz;

UPDATE public.profiles AS p
SET created_at = COALESCE(p.created_at, u.created_at, now()),
    updated_at = COALESCE(p.updated_at, p.created_at, u.updated_at, u.created_at, now())
FROM auth.users AS u
WHERE u.id = p.id
  AND (p.created_at IS NULL OR p.updated_at IS NULL);

UPDATE public.profiles
SET created_at = COALESCE(created_at, now()),
    updated_at = COALESCE(updated_at, created_at, now())
WHERE created_at IS NULL OR updated_at IS NULL;

ALTER TABLE public.profiles
  ALTER COLUMN created_at SET DEFAULT now(),
  ALTER COLUMN created_at SET NOT NULL,
  ALTER COLUMN updated_at SET DEFAULT now(),
  ALTER COLUMN updated_at SET NOT NULL;

-- Remove the legacy auth signup trigger/function and the old broad profile policy.
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
DROP POLICY IF EXISTS "read profiles" ON public.profiles;

DO $drop_legacy_functions$
DECLARE
  legacy_trigger record;
BEGIN
  -- Remove any additional trigger name that still calls the old handler.
  FOR legacy_trigger IN
    SELECT trigger_row.tgname
    FROM pg_catalog.pg_trigger AS trigger_row
    JOIN pg_catalog.pg_proc AS function_row ON function_row.oid = trigger_row.tgfoid
    JOIN pg_catalog.pg_namespace AS namespace_row ON namespace_row.oid = function_row.pronamespace
    WHERE trigger_row.tgrelid = 'auth.users'::pg_catalog.regclass
      AND NOT trigger_row.tgisinternal
      AND namespace_row.nspname = 'public'
      AND function_row.proname = 'handle_new_user'
  LOOP
    EXECUTE pg_catalog.format('DROP TRIGGER %I ON auth.users', legacy_trigger.tgname);
  END LOOP;

  IF to_regprocedure('public.handle_new_user()') IS NOT NULL THEN
    DROP FUNCTION public.handle_new_user();
  END IF;
  IF to_regprocedure('public.is_owner()') IS NOT NULL THEN
    DROP FUNCTION public.is_owner();
  END IF;
END;
$drop_legacy_functions$;

-- Keep the intended read policy and remove direct client writes. Profile changes
-- now go through admin_manage_profile, which serializes owner checks and writes.
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_insert_owner_only" ON public.profiles;
DROP POLICY IF EXISTS "profiles_update_owner_only" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_own_or_owner" ON public.profiles;
CREATE POLICY "profiles_select_own_or_owner"
  ON public.profiles FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_active_owner());

REVOKE ALL ON TABLE public.profiles FROM anon, authenticated, service_role;
GRANT SELECT ON TABLE public.profiles TO authenticated, service_role;

-- Recreate updated_at trigger in case the old setup omitted it.
DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- One transaction-safe entry point for all profile mutations from the Edge Function.
-- The Edge Function verifies the bearer token; this function independently checks
-- that the supplied actor is still an active owner before applying the mutation.
CREATE OR REPLACE FUNCTION public.admin_manage_profile(
  p_actor_id uuid,
  p_action text,
  p_user_id uuid,
  p_full_name text DEFAULT NULL,
  p_role text DEFAULT NULL,
  p_active boolean DEFAULT NULL,
  p_created_at timestamptz DEFAULT NULL,
  p_updated_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_target public.profiles%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
  v_profile_attnum smallint;
  v_fk record;
  v_position integer;
  v_user_attnum smallint;
  v_user_column text;
  v_has_history boolean;
BEGIN
  IF p_actor_id IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'User and owner IDs are required.' USING ERRCODE = '22023';
  END IF;

  -- Serialize owner count checks with all other user mutations.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('srt_admin_manage_profile')::bigint
  );

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles AS actor
    WHERE actor.id = p_actor_id AND actor.role = 'owner' AND actor.active = true
  ) THEN
    RAISE EXCEPTION 'Only an active owner can manage users.' USING ERRCODE = '42501';
  END IF;

  IF p_action = 'create' THEN
    IF p_role IS NULL OR p_role NOT IN ('owner', 'delivery')
      OR p_full_name IS NULL OR btrim(p_full_name) = '' THEN
      RAISE EXCEPTION 'A valid name and role are required.' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM auth.users AS au WHERE au.id = p_user_id) THEN
      RAISE EXCEPTION 'The Auth login was not found.' USING ERRCODE = 'P0002';
    END IF;
    IF EXISTS (SELECT 1 FROM public.profiles AS existing WHERE existing.id = p_user_id) THEN
      RAISE EXCEPTION 'This login already has an app profile.' USING ERRCODE = '23505';
    END IF;
    INSERT INTO public.profiles (id, full_name, role, active)
    VALUES (p_user_id, btrim(p_full_name), p_role, COALESCE(p_active, true))
    RETURNING * INTO v_profile;
    RETURN pg_catalog.to_jsonb(v_profile);
  END IF;

  IF p_action = 'restore' THEN
    -- Compensation path used only when Auth deletion fails after profile deletion.
    IF NOT EXISTS (SELECT 1 FROM auth.users AS au WHERE au.id = p_user_id) THEN
      RAISE EXCEPTION 'Cannot restore the profile because the Auth login no longer exists.'
        USING ERRCODE = 'P0002';
    END IF;
    IF p_role IS NOT NULL AND p_role NOT IN ('owner', 'delivery') THEN
      RAISE EXCEPTION 'Role must be owner or delivery.' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.profiles (id, full_name, role, active, created_at, updated_at)
    VALUES (
      p_user_id,
      COALESCE(NULLIF(btrim(p_full_name), ''), 'Team member'),
      COALESCE(p_role, 'delivery'),
      COALESCE(p_active, false),
      COALESCE(p_created_at, now()),
      COALESCE(p_updated_at, now())
    )
    RETURNING * INTO v_profile;
    RETURN pg_catalog.to_jsonb(v_profile);
  END IF;

  SELECT * INTO v_target
  FROM public.profiles AS target
  WHERE target.id = p_user_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found.' USING ERRCODE = 'P0002';
  END IF;

  IF p_action = 'update' THEN
    IF p_full_name IS NULL OR btrim(p_full_name) = ''
      OR p_role IS NULL OR p_role NOT IN ('owner', 'delivery') THEN
      RAISE EXCEPTION 'A valid name and role are required.' USING ERRCODE = '22023';
    END IF;
    IF v_target.id = p_actor_id AND v_target.role IS DISTINCT FROM p_role THEN
      RAISE EXCEPTION 'You cannot change your own role.' USING ERRCODE = '42501';
    END IF;
    IF v_target.role = 'owner' AND v_target.active AND p_role <> 'owner'
      AND NOT EXISTS (
        SELECT 1 FROM public.profiles AS other_owner
        WHERE other_owner.role = 'owner' AND other_owner.active = true
          AND other_owner.id <> v_target.id
      ) THEN
      RAISE EXCEPTION 'At least one active owner is required. Make another user an owner first.'
        USING ERRCODE = '23514';
    END IF;
    UPDATE public.profiles
    SET full_name = btrim(p_full_name), role = p_role
    WHERE id = p_user_id
    RETURNING * INTO v_profile;
    RETURN pg_catalog.to_jsonb(v_profile);
  ELSIF p_action = 'set_active' THEN
    IF p_active IS NULL THEN
      RAISE EXCEPTION 'Choose whether the account should be active.' USING ERRCODE = '22023';
    END IF;
    IF v_target.id = p_actor_id AND v_target.active IS DISTINCT FROM p_active THEN
      RAISE EXCEPTION 'You cannot deactivate your own account.' USING ERRCODE = '42501';
    END IF;
    IF v_target.role = 'owner' AND v_target.active AND NOT p_active
      AND NOT EXISTS (
        SELECT 1 FROM public.profiles AS other_owner
        WHERE other_owner.role = 'owner' AND other_owner.active = true
          AND other_owner.id <> v_target.id
      ) THEN
      RAISE EXCEPTION 'At least one active owner is required. Make another user an owner first.'
        USING ERRCODE = '23514';
    END IF;
    UPDATE public.profiles SET active = p_active
    WHERE id = p_user_id
    RETURNING * INTO v_profile;
    RETURN pg_catalog.to_jsonb(v_profile);
  ELSIF p_action = 'delete' THEN
    IF v_target.id = p_actor_id THEN
      RAISE EXCEPTION 'You cannot delete your own account.' USING ERRCODE = '42501';
    END IF;
    IF v_target.role = 'owner' AND v_target.active
      AND NOT EXISTS (
        SELECT 1 FROM public.profiles AS other_owner
        WHERE other_owner.role = 'owner' AND other_owner.active = true
          AND other_owner.id <> v_target.id
      ) THEN
      RAISE EXCEPTION 'At least one active owner is required. Make another user an owner first.'
        USING ERRCODE = '23514';
    END IF;

    -- Discover every FK column pointing to profiles.id, so new user-history
    -- tables are covered automatically. FOR UPDATE above blocks concurrent FK inserts.
    SELECT attnum INTO v_profile_attnum
    FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.profiles'::pg_catalog.regclass AND attname = 'id'
      AND NOT attisdropped;
    FOR v_fk IN
      SELECT con.conrelid, con.conkey, con.confkey
      FROM pg_catalog.pg_constraint AS con
      WHERE con.contype = 'f'
        AND con.confrelid = 'public.profiles'::pg_catalog.regclass
        AND con.conrelid <> 'public.profiles'::pg_catalog.regclass
    LOOP
      v_position := pg_catalog.array_position(v_fk.confkey, v_profile_attnum);
      IF v_position IS NULL THEN CONTINUE; END IF;
      v_user_attnum := v_fk.conkey[v_position];
      SELECT a.attname INTO v_user_column
      FROM pg_catalog.pg_attribute AS a
      WHERE a.attrelid = v_fk.conrelid AND a.attnum = v_user_attnum
        AND NOT a.attisdropped;
      EXECUTE pg_catalog.format(
        'SELECT EXISTS (SELECT 1 FROM %s WHERE %I = $1)',
        v_fk.conrelid::pg_catalog.regclass,
        v_user_column
      ) INTO v_has_history USING p_user_id;
      IF v_has_history THEN
        RAISE EXCEPTION 'This user has business records and cannot be deleted. Deactivate the account instead; history must be kept.'
          USING ERRCODE = '23503';
      END IF;
    END LOOP;

    DELETE FROM public.profiles WHERE id = p_user_id;
    RETURN pg_catalog.jsonb_build_object('deleted', true, 'profile', pg_catalog.to_jsonb(v_target));
  END IF;

  RAISE EXCEPTION 'Unknown user action.' USING ERRCODE = '22023';
END;
$$;

REVOKE ALL ON FUNCTION public.admin_manage_profile(uuid, text, uuid, text, text, boolean, timestamptz, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_manage_profile(uuid, text, uuid, text, text, boolean, timestamptz, timestamptz)
  TO service_role;

-- service_role needs read access for list/caller/target queries in admin-users.
GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT ON TABLE public.profiles TO service_role;

COMMIT;
