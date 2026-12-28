// Supabase Edge Function: admin-users
// Owner-only user management for SRT Egg Center.
//
// Actions: list | create | update | set_active | reset_password | delete
//
// Deploy (the function checks the caller's session and active-owner profile itself):
//   supabase functions deploy admin-users --no-verify-jwt
//
// Required secrets: none to set by hand. Supabase provides SUPABASE_URL,
// SUPABASE_ANON_KEY (or SUPABASE_PUBLISHABLE_KEY) and SUPABASE_SERVICE_ROLE_KEY
// (or SUPABASE_SECRET_KEY) to Edge Functions automatically.
// The service key is used ONLY inside this server-side function, never in the browser.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import {
  RuleError,
  assertCanManageUsers,
  isUuid,
  validateEmail,
  validateFullName,
  validatePassword,
  validateRole,
  type UserRole,
} from './rules.ts'

// APP_ORIGIN is optional and must be ONE exact origin (scheme + host, no trailing slash),
// e.g. https://srt-egg-center.pages.dev. When unset, CORS allows any origin (auth still
// requires a Bearer token, never a cookie).
const APP_ORIGIN = (Deno.env.get('APP_ORIGIN') ?? '').trim().replace(/\/+$/, '')

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': APP_ORIGIN || '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}

/** Reads a secret from the first available env name; handles the JSON key bundles of newer Supabase projects. */
function readKey(names: string[]): string {
  for (const name of names) {
    const raw = Deno.env.get(name)?.trim()
    if (!raw) continue
    if (raw.startsWith('{')) {
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>
        if (typeof parsed.default === 'string' && parsed.default) return parsed.default
      } catch {
        // fall through to next name
      }
      continue
    }
    return raw
  }
  return ''
}

interface ProfileRow {
  id: string
  full_name: string
  role: UserRole
  active: boolean
  created_at: string
  updated_at: string
}

function friendlyAuthAdminError(message: string | undefined, fallback: string): string {
  const msg = (message ?? '').toLowerCase()
  if (msg.includes('already') && (msg.includes('registered') || msg.includes('exists'))) {
    return 'A user with this email already exists.'
  }
  if (msg.includes('password')) {
    return 'Password is not accepted. Use at least 8 characters.'
  }
  if (msg.includes('email') && msg.includes('invalid')) {
    return 'Enter a valid email address.'
  }
  if (msg.includes('rate limit') || msg.includes('too many')) {
    return 'Too many attempts. Please wait a minute and try again.'
  }
  return fallback
}

async function getTarget(admin: SupabaseClient, id: unknown): Promise<ProfileRow> {
  if (id === undefined || id === null || id === '') throw new RuleError('User id is required.')
  if (!isUuid(id)) throw new RuleError('User not found.', 404)
  const userId = id.trim()

  const { data, error } = await admin
    .from('profiles')
    .select('id, full_name, role, active, created_at, updated_at')
    .eq('id', userId)
    .maybeSingle()
  if (error) {
    const statusByCode: Record<string, number> = {
      '22023': 400,
      '42501': 403,
      'P0002': 404,
      '23503': 409,
      '23505': 409,
      '23514': 409,
    }
    const status = statusByCode[error.code ?? '']
    if (status) throw new RuleError(error.message, status)
    throw new Error(error.message)
  }
  if (!data) throw new RuleError('User not found.', 404)

  const target: ProfileRow = {
    id: String(data.id),
    full_name: String(data.full_name),
    role: data.role as UserRole,
    active: Boolean(data.active),
    created_at: String(data.created_at),
    updated_at: String(data.updated_at),
  }

  return target
}

async function mutateProfile(
  admin: SupabaseClient,
  actorId: string,
  action: 'create' | 'update' | 'set_active' | 'delete' | 'restore',
  targetId: string,
  fields: Partial<Pick<ProfileRow, 'full_name' | 'role' | 'active' | 'created_at' | 'updated_at'>> = {}
): Promise<ProfileRow | { deleted: true; profile: ProfileRow }> {
  const { data, error } = await admin.rpc('admin_manage_profile', {
    p_actor_id: actorId,
    p_action: action,
    p_user_id: targetId,
    p_full_name: fields.full_name ?? null,
    p_role: fields.role ?? null,
    p_active: fields.active ?? null,
    p_created_at: fields.created_at ?? null,
    p_updated_at: fields.updated_at ?? null,
  })
  if (error) {
    const statusByCode: Record<string, number> = {
      '22023': 400,
      '42501': 403,
      'P0002': 404,
      '23503': 409,
      '23505': 409,
      '23514': 409,
    }
    const status = statusByCode[error.code ?? '']
    if (status) throw new RuleError(error.message, status)
    throw new Error(error.message)
  }
  if (!data || typeof data !== 'object') throw new Error('The database did not return the updated user profile.')
  return data as ProfileRow | { deleted: true; profile: ProfileRow }
}

async function handleList(admin: SupabaseClient): Promise<Response> {
  const { data: profiles, error } = await admin
    .from('profiles')
    .select('id, full_name, role, active, created_at, updated_at')
    .order('created_at', { ascending: true })
  if (error) throw new Error(error.message)

  const logins = new Map<string, { email: string; last_sign_in_at: string | null; created_at: string }>()
  let page = 1
  const perPage = 1000
  for (;;) {
    const { data, error: listError } = await admin.auth.admin.listUsers({ page, perPage })
    if (listError) throw new Error(listError.message)
    const users = data?.users ?? []
    for (const u of users) {
      logins.set(u.id, {
        email: u.email ?? '',
        last_sign_in_at: u.last_sign_in_at ?? null,
        created_at: u.created_at ?? '',
      })
    }
    if (users.length < perPage) break
    page += 1
  }

  const users = (profiles ?? []).map((p) => {
    const login = logins.get(String(p.id))
    return {
      id: String(p.id),
      full_name: String(p.full_name),
      role: p.role as UserRole,
      active: Boolean(p.active),
      created_at: String(p.created_at),
      updated_at: String(p.updated_at),
      email: login?.email ?? '(no login email)',
      last_sign_in_at: login?.last_sign_in_at ?? null,
    }
  })

  // Auth accounts created directly in the Supabase dashboard do not have an app
  // role until a matching profile is added. Return them separately so the owner
  // can find and repair mismatches instead of assuming the account is missing.
  const profileIds = new Set((profiles ?? []).map((p) => String(p.id)))
  const unlinkedAccounts = [...logins.entries()]
    .filter(([id]) => !profileIds.has(id))
    .map(([id, login]) => ({
      id,
      email: login.email || '(no email)',
      created_at: login.created_at,
    }))

  return jsonResponse({ users, unlinked_accounts: unlinkedAccounts })
}

async function handleCreate(admin: SupabaseClient, callerId: string, payload: Record<string, unknown>): Promise<Response> {
  const full_name = validateFullName(payload.full_name)
  const email = validateEmail(payload.email)
  const password = validatePassword(payload.password)
  const role = validateRole(payload.role)

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name },
  })
  if (createError || !created?.user) {
    return jsonResponse(
      { error: friendlyAuthAdminError(createError?.message, 'Could not create the user. Please try again.') },
      400
    )
  }

  const userId = created.user.id
  let profile: ProfileRow
  try {
    profile = await mutateProfile(admin, callerId, 'create', userId, { full_name, role, active: true }) as ProfileRow
  } catch (profileError) {
    // Roll back the Auth login if the transactional profile creation fails.
    const { error: rollbackError } = await admin.auth.admin.deleteUser(userId)
    const reason = profileError instanceof Error ? profileError.message : 'Could not save the user profile.'
    if (rollbackError) {
      throw new Error(`${reason} The new Auth login could not be rolled back: ${rollbackError.message}`)
    }
    if (profileError instanceof RuleError) throw profileError
    throw new Error(reason)
  }

  return jsonResponse({ user: { ...profile, email, last_sign_in_at: null } })
}

async function handleUpdate(
  admin: SupabaseClient,
  callerId: string,
  payload: Record<string, unknown>
): Promise<Response> {
  const target = await getTarget(admin, payload.id)
  const full_name = validateFullName(payload.full_name)
  const role = validateRole(payload.role)
  const updated = await mutateProfile(admin, callerId, 'update', target.id, { full_name, role })

  return jsonResponse({ user: updated })
}

async function handleSetActive(
  admin: SupabaseClient,
  callerId: string,
  payload: Record<string, unknown>
): Promise<Response> {
  if (typeof payload.active !== 'boolean') throw new RuleError('Choose whether the account should be active.')
  const nextActive = payload.active

  const target = await getTarget(admin, payload.id)
  const updated = await mutateProfile(admin, callerId, 'set_active', target.id, { active: nextActive })

  return jsonResponse({ user: updated })
}

async function handleResetPassword(
  admin: SupabaseClient,
  payload: Record<string, unknown>
): Promise<Response> {
  const target = await getTarget(admin, payload.id)
  const password = validatePassword(payload.password)

  const { error } = await admin.auth.admin.updateUserById(target.id, { password, email_confirm: true })
  if (error) {
    return jsonResponse(
      { error: friendlyAuthAdminError(error.message, 'Could not reset the password. Please try again.') },
      400
    )
  }
  return jsonResponse({ ok: true })
}

async function handleDelete(
  admin: SupabaseClient,
  callerId: string,
  payload: Record<string, unknown>
): Promise<Response> {
  const target = await getTarget(admin, payload.id)
  if (target.id === callerId) throw new RuleError('You cannot delete your own account.')

  // The database function locks the profile, checks every profile FK, enforces
  // self/last-owner rules, then removes the profile in a single transaction.
  await mutateProfile(admin, callerId, 'delete', target.id)

  const { error: authDeleteError } = await admin.auth.admin.deleteUser(target.id)
  if (authDeleteError) {
    // Auth Admin is an HTTP service and cannot share the Postgres transaction.
    // Restore the original profile through the same guarded database function.
    try {
      await mutateProfile(admin, callerId, 'restore', target.id, target)
    } catch (restoreError) {
      const reason = restoreError instanceof Error ? restoreError.message : 'Unknown restore error.'
      throw new Error(`Auth user deletion failed (${authDeleteError.message}) and profile recovery failed (${reason}). Contact support before retrying.`)
    }
    return jsonResponse(
      { error: friendlyAuthAdminError(authDeleteError.message, `Could not delete the login. The profile was restored. ${authDeleteError.message}`) },
      400
    )
  }

  return jsonResponse({ ok: true })
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS })
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405)

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const anonKey = readKey(['SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_PUBLISHABLE_KEYS'])
    const serviceKey = readKey(['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY', 'SUPABASE_SECRET_KEYS'])
    if (!supabaseUrl || !anonKey || !serviceKey) {
      return jsonResponse({ error: 'Server is not configured for user management.' }, 500)
    }

    const authHeader = req.headers.get('Authorization') ?? ''
    const token = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
    if (!token) return jsonResponse({ error: 'You must be signed in.' }, 401)

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: userData, error: userError } = await userClient.auth.getUser(token)
    if (userError || !userData.user) {
      return jsonResponse({ error: 'Your session has expired. Please sign in again.' }, 401)
    }

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })

    const { data: caller, error: callerError } = await admin
      .from('profiles')
      .select('id, role, active')
      .eq('id', userData.user.id)
      .maybeSingle()
    if (callerError) throw new Error(`Could not verify your account: ${callerError.message}`)
    if (!caller) return jsonResponse({ error: 'Only an active owner can manage users.' }, 403)
    assertCanManageUsers(caller.role, caller.active)

    let payload: Record<string, unknown>
    try {
      const parsed: unknown = await req.json()
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return jsonResponse({ error: 'Invalid request.' }, 400)
      }
      payload = parsed as Record<string, unknown>
    } catch {
      return jsonResponse({ error: 'Invalid request.' }, 400)
    }

    const action = typeof payload.action === 'string' ? payload.action : ''
    switch (action) {
      case 'list':
        return await handleList(admin)
      case 'create':
        return await handleCreate(admin, caller.id, payload)
      case 'update':
        return await handleUpdate(admin, caller.id, payload)
      case 'set_active':
        return await handleSetActive(admin, caller.id, payload)
      case 'reset_password':
        return await handleResetPassword(admin, payload)
      case 'delete':
        return await handleDelete(admin, caller.id, payload)
      default:
        return jsonResponse({ error: 'Unknown action.' }, 400)
    }
  } catch (err) {
    if (err instanceof RuleError) return jsonResponse({ error: err.message }, err.status)
    console.error('admin-users error', err)
    const message = err instanceof Error && err.message.trim()
      ? err.message
      : 'Something went wrong while managing users. Please try again.'
    return jsonResponse({ error: message }, 500)
  }
})
