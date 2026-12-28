-- step1_users_verify.sql
-- Repeatable transactional test suite for Step 1 user protection (runs inside BEGIN ... ROLLBACK).
-- Needs an active owner profile and an active delivery profile (seed them first, see supabase/README.md).
--
-- Verifies in Postgres (in addition to admin-users rules tested in Vitest):
--   1. Last-active-owner protection remains active for database mutations.
--   2. admin_manage_profile performs owner mutations and is transaction-safe.
--   3. App roles cannot write profiles directly or execute the admin RPC.

BEGIN;

DO $$
DECLARE
  v_owner_id uuid;
  v_delivery_id uuid;
  v_rows integer;
BEGIN
  SELECT id INTO v_owner_id
  FROM public.profiles
  WHERE role = 'owner' AND active = true
  ORDER BY created_at ASC
  LIMIT 1;

  SELECT id INTO v_delivery_id
  FROM public.profiles
  WHERE role = 'delivery' AND active = true
  ORDER BY created_at ASC
  LIMIT 1;

  IF v_owner_id IS NULL OR v_delivery_id IS NULL THEN
    RAISE EXCEPTION 'Seed an active owner and an active delivery profile before running step1_users_verify.sql';
  END IF;

  -- ========================================================================== 
  -- 1. LAST ACTIVE OWNER PROTECTION (runs as the unrestricted session role)
  -- ==========================================================================
  -- Make sure no leftover JWT claim from another test is active.
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', '', true);

  -- Leave exactly one active owner inside this transaction (everything rolls back at the end)
  UPDATE public.profiles
  SET role = 'delivery'
  WHERE role = 'owner' AND active = true AND id <> v_owner_id;

  -- Demote the last active owner -> blocked
  BEGIN
    UPDATE public.profiles SET role = 'delivery' WHERE id = v_owner_id;
    RAISE EXCEPTION 'Expected last-owner demote to be blocked';
  EXCEPTION WHEN SQLSTATE '23514' THEN
    NULL;
  END;

  -- Deactivate the last active owner -> blocked
  BEGIN
    UPDATE public.profiles SET active = false WHERE id = v_owner_id;
    RAISE EXCEPTION 'Expected last-owner deactivate to be blocked';
  EXCEPTION WHEN SQLSTATE '23514' THEN
    NULL;
  END;

  -- Delete the last active owner profile -> blocked
  BEGIN
    DELETE FROM public.profiles WHERE id = v_owner_id;
    RAISE EXCEPTION 'Expected last-owner delete to be blocked';
  EXCEPTION WHEN SQLSTATE '23514' THEN
    NULL;
  END;

  -- Sanity: the owner is still an active owner
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = v_owner_id AND role = 'owner' AND active = true
  ) THEN
    RAISE EXCEPTION 'Last active owner protection left the owner changed';
  END IF;

  -- ========================================================================
  -- 2. OWNER MUTATIONS USE THE DATABASE RPC
  -- ========================================================================
  PERFORM public.admin_manage_profile(
    v_owner_id, 'set_active', v_delivery_id,
    NULL, NULL, false, NULL, NULL
  );
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_delivery_id AND active = false) THEN
    RAISE EXCEPTION 'admin_manage_profile did not deactivate the delivery user';
  END IF;
  PERFORM public.admin_manage_profile(
    v_owner_id, 'set_active', v_delivery_id,
    NULL, NULL, true, NULL, NULL
  );
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_delivery_id AND active = true) THEN
    RAISE EXCEPTION 'admin_manage_profile did not reactivate the delivery user';
  END IF;

  IF has_table_privilege('authenticated', 'public.profiles', 'INSERT')
    OR has_table_privilege('authenticated', 'public.profiles', 'UPDATE')
    OR has_table_privilege('authenticated', 'public.profiles', 'DELETE') THEN
    RAISE EXCEPTION 'authenticated still has direct profile write privileges';
  END IF;
  IF has_function_privilege('authenticated',
    'public.admin_manage_profile(uuid,text,uuid,text,text,boolean,timestamptz,timestamptz)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated can execute the service-only profile mutation RPC';
  END IF;
  IF NOT has_function_privilege('service_role',
    'public.admin_manage_profile(uuid,text,uuid,text,text,boolean,timestamptz,timestamptz)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role cannot execute the profile mutation RPC';
  END IF;

  -- ==========================================================================
  -- 3. OWNER DIRECT TABLE WRITES ARE REFUSED
  -- ==========================================================================
  PERFORM set_config('request.jwt.claim.sub', v_owner_id::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;

  -- Direct profile writes are blocked; owners must go through the Edge Function/RPC.
  BEGIN
    UPDATE public.profiles SET role = 'delivery' WHERE id = v_owner_id;
    RAISE EXCEPTION 'Expected self role change to be blocked';
  EXCEPTION
    WHEN SQLSTATE '23514' THEN NULL;
    WHEN SQLSTATE '42501' THEN NULL;
  END;

  -- Owner direct active-flag update is blocked.
  BEGIN
    UPDATE public.profiles SET active = false WHERE id = v_owner_id;
    RAISE EXCEPTION 'Expected self deactivation to be blocked';
  EXCEPTION
    WHEN SQLSTATE '23514' THEN NULL;
    WHEN SQLSTATE '42501' THEN NULL;
  END;

  -- ==========================================================================
  -- 4. DELIVERY ROLE CANNOT ESCALATE VIA DIRECT TABLE UPDATE
  -- ==========================================================================
  PERFORM set_config('request.jwt.claim.sub', v_delivery_id::text, true);

  BEGIN
    UPDATE public.profiles SET role = 'owner' WHERE id = v_delivery_id;
    RAISE EXCEPTION 'Expected delivery direct role update to be blocked';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    UPDATE public.profiles SET active = false WHERE id = v_delivery_id;
    RAISE EXCEPTION 'Expected delivery direct active update to be blocked';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  RESET ROLE;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = v_delivery_id AND role = 'delivery' AND active = true
  ) THEN
    RAISE EXCEPTION 'Delivery profile was modified';
  END IF;

  RAISE NOTICE 'ALL STEP 1 DB USER-PROTECTION TESTS PASSED';
END $$;

ROLLBACK;
