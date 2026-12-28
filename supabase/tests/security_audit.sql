-- security_audit.sql
-- Read-only security audit for SRT Egg Center. Safe to run any time in the SQL Editor.
-- Run after migrations 0001-0007. Every "bad" query below should return ZERO rows
-- (except the informational listings, which are labelled).
--
-- Manual checks that cannot be done from SQL (verify in the dashboard once):
--   * Authentication -> Sign In / Providers -> "Allow new users to sign up" is OFF.
--   * The admin-users Edge Function is deployed and verifies the caller itself
--     (supabase/config.toml sets verify_jwt = false; the function calls auth.getUser
--     and requires an active owner profile).
--   * No service_role / secret key exists in the frontend build or repository.

-- ============================================================================
-- 1. Every public table must have RLS enabled AND forced, with at least one policy
--    Expected: zero rows.
-- ============================================================================
SELECT c.relname AS table_missing_rls,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS rls_forced,
       (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policy_count
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
  AND (
    NOT c.relrowsecurity
    OR NOT c.relforcerowsecurity
    OR NOT EXISTS (
      SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname
    )
  )
ORDER BY c.relname;

-- Informational: RLS status of all public tables (expected: enabled=true, forced=true)
SELECT c.relname AS table_name,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS rls_forced,
       (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policies
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
ORDER BY c.relname;

-- Informational: all policies (confirm payments / delivery_item_costs / product_costs /
-- purchases / purchase_items / stock_movements / suppliers are owner-only, and
-- deliveries / delivery_items allow owner-or-own select only)
SELECT tablename, policyname, cmd, roles::text AS roles, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- ============================================================================
-- 2. No table should be readable/writable by anon directly
--    Expected: zero rows.
-- ============================================================================
SELECT t.table_name, p.privilege_type
FROM information_schema.tables t
CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) AS p(privilege_type)
WHERE t.table_schema = 'public'
  AND t.table_type = 'BASE TABLE'
  AND has_table_privilege('anon', format('public.%I', t.table_name), p.privilege_type)
ORDER BY t.table_name, p.privilege_type;

-- ============================================================================
-- 3. SECURITY DEFINER functions must all pin search_path
--    Expected: zero rows.
-- ============================================================================
SELECT p.proname,
       pg_get_function_identity_arguments(p.oid) AS args,
       p.proconfig
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prosecdef
  AND NOT EXISTS (
    SELECT 1
    FROM unnest(COALESCE(p.proconfig, ARRAY[]::text[])) AS cfg
    WHERE cfg LIKE 'search_path=%'
  )
ORDER BY p.proname;

-- Informational: every SECURITY DEFINER function and its settings
SELECT p.proname,
       pg_get_function_identity_arguments(p.oid) AS args,
       p.proconfig
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prosecdef
ORDER BY p.proname, args;

-- ============================================================================
-- 4. No callable function may be executable by anon / PUBLIC
--    (trigger functions are excluded here: they return "trigger", cannot be called
--    directly with SELECT/PostgREST, and only run from their triggers.)
--    Expected: zero rows.
-- ============================================================================
SELECT p.proname,
       pg_get_function_identity_arguments(p.oid) AS args,
       pg_get_function_result(p.oid) AS returns
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prokind = 'f'
  AND p.prorettype <> 'trigger'::regtype
  AND has_function_privilege('anon', p.oid, 'EXECUTE')
ORDER BY p.proname;

-- Informational: trigger functions executable by anon/PUBLIC (safe: trigger-only, cannot be called directly)
SELECT p.proname, pg_get_function_result(p.oid) AS returns
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prokind = 'f'
  AND p.prorettype = 'trigger'::regtype
  AND has_function_privilege('anon', p.oid, 'EXECUTE')
ORDER BY p.proname;

-- ============================================================================
-- 5. Informational: which functions each API role can execute
-- ============================================================================
SELECT p.proname,
       pg_get_function_identity_arguments(p.oid) AS args,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_exec
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prokind = 'f'
ORDER BY p.proname, args;

-- ============================================================================
-- 6. Informational: triggers protecting profiles
--    Expected: trg_profiles_updated_at, trg_guard_profile_sensitive_columns,
--              trg_guard_last_active_owner
-- ============================================================================
SELECT t.tgname, pg_get_triggerdef(t.oid) AS definition
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname = 'profiles' AND NOT t.tgisinternal
ORDER BY t.tgname;

-- ============================================================================
-- 7. Profile writes must go through the service-only transaction-safe RPC.
--    Expected: the first query returns zero rows; the second returns true.
-- ============================================================================
SELECT role_name, privilege_type
FROM (VALUES ('anon'::text), ('authenticated'::text), ('service_role'::text)) AS roles(role_name)
CROSS JOIN (VALUES ('INSERT'::text), ('UPDATE'::text), ('DELETE'::text)) AS privileges(privilege_type)
WHERE has_table_privilege(role_name, 'public.profiles', privilege_type)
ORDER BY role_name, privilege_type;

SELECT has_function_privilege(
  'service_role',
  'public.admin_manage_profile(uuid,text,uuid,text,text,boolean,timestamptz,timestamptz)',
  'EXECUTE'
) AS service_role_can_manage_profiles;
