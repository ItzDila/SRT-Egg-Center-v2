-- Read-only diagnostics for legacy user setup. Safe to run before 0007.

-- 1. Check profile columns, including the timestamps required by the current app.
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'profiles'
ORDER BY ordinal_position;

-- 2. Check for the older Auth trigger and the function it calls.
SELECT
  trigger_row.tgname AS trigger_name,
  namespace_row.nspname AS function_schema,
  function_row.proname AS function_name,
  pg_catalog.pg_get_triggerdef(trigger_row.oid) AS trigger_definition
FROM pg_catalog.pg_trigger AS trigger_row
JOIN pg_catalog.pg_proc AS function_row ON function_row.oid = trigger_row.tgfoid
JOIN pg_catalog.pg_namespace AS namespace_row ON namespace_row.oid = function_row.pronamespace
WHERE trigger_row.tgrelid = 'auth.users'::pg_catalog.regclass
  AND NOT trigger_row.tgisinternal
  AND (trigger_row.tgname = 'on_auth_user_created' OR function_row.proname = 'handle_new_user');

-- 3. Check for leftover legacy functions.
SELECT namespace_row.nspname AS function_schema, function_row.proname AS function_name,
       pg_catalog.pg_get_function_identity_arguments(function_row.oid) AS arguments
FROM pg_catalog.pg_proc AS function_row
JOIN pg_catalog.pg_namespace AS namespace_row ON namespace_row.oid = function_row.pronamespace
WHERE namespace_row.nspname = 'public'
  AND function_row.proname IN ('handle_new_user', 'is_owner')
ORDER BY function_row.proname;

-- 4. Check old and current policies on public.profiles.
SELECT policyname, cmd, roles, qual, with_check
FROM pg_catalog.pg_policies
WHERE schemaname = 'public' AND tablename = 'profiles'
ORDER BY policyname;

-- 5. Check current profile table privileges. The final state should give
-- authenticated SELECT only, and service_role SELECT plus RPC execution.
SELECT grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public' AND table_name = 'profiles'
  AND grantee IN ('anon', 'authenticated', 'service_role')
ORDER BY grantee, privilege_type;
