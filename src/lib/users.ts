import { getSupabaseClient } from './supabase'
import type { UnlinkedAuthAccount, UserAccount, UserRole } from '../types/auth'

export interface UserList extends Array<UserAccount> {
  unlinkedAccounts?: UnlinkedAuthAccount[]
}

async function readFunctionError(error: unknown): Promise<string> {
  const fallback = 'Could not complete the user management request. Please try again.'
  if (!error || typeof error !== 'object') return fallback

  const err = error as { message?: unknown; context?: unknown; name?: unknown; status?: unknown }
  const ctx = err.context

  if (ctx && typeof ctx === 'object') {
    const maybeResponse = ctx as Partial<Response>
    const status = typeof maybeResponse.status === 'number' ? maybeResponse.status : undefined
    if (typeof maybeResponse.json === 'function') {
      try {
        const response = typeof maybeResponse.clone === 'function' ? maybeResponse.clone() : maybeResponse as Response
        const body = (await response.json()) as { error?: unknown; message?: unknown } | null
        if (body && typeof body.error === 'string' && body.error) return body.error
        if (body && typeof body.message === 'string' && body.message) return body.message
      } catch {
        try {
          const response = typeof maybeResponse.clone === 'function' ? maybeResponse.clone() : maybeResponse as Response
          const text = (await response.text()).trim()
          if (text && !text.startsWith('<')) return text.slice(0, 500)
        } catch {
          // Use the HTTP status below when the response body cannot be read.
        }
      }
      if (status === 404) {
        return 'User management is not set up yet. Ask your administrator to deploy the admin-users function.'
      }
      if (status === 401) return 'Your session expired. Sign out and sign in again.'
      if (status === 403) return 'Only an active owner can manage users.'
      if (status) return `User management request failed with HTTP ${status}. Check the admin-users function logs for details.`
    } else if (typeof (ctx as { error?: unknown }).error === 'string') {
      return String((ctx as { error?: unknown }).error)
    }
  }

  const msg = typeof err.message === 'string' ? err.message : ''
  const status = typeof err.status === 'number' ? err.status : undefined
  if (msg.toLowerCase().includes('failed to send a request') || msg.toLowerCase().includes('fetch')) {
    return 'Cannot reach the server. Please check your internet connection and try again.'
  }
  if (msg.toLowerCase().includes('non-2xx') && status) {
    return `User management request failed with HTTP ${status}. Check the admin-users function logs for details.`
  }
  if (msg.trim()) return msg
  return fallback
}

function functionErrorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined
  const value = error as { status?: unknown; context?: { status?: unknown } }
  if (typeof value.context?.status === 'number') return value.context.status
  return typeof value.status === 'number' ? value.status : undefined
}

async function callAdmin<T>(body: Record<string, unknown>): Promise<T> {
  const supabase = getSupabaseClient()
  let { data, error } = await supabase.functions.invoke('admin-users', { body })

  // Edge Functions can receive an expired bearer token before the client's
  // automatic refresh has completed. Refresh once and retry the exact request.
  if (error && functionErrorStatus(error) === 401) {
    const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession()
    if (!refreshError && refreshed.session) {
      const retry = await supabase.functions.invoke('admin-users', { body })
      data = retry.data
      error = retry.error
    }
  }

  if (error) throw new Error(await readFunctionError(error))
  if (data && typeof data === 'object' && 'error' in data) {
    const message = (data as { error?: unknown }).error
    if (typeof message === 'string' && message) throw new Error(message)
  }
  return data as T
}

export async function fetchUsers(): Promise<UserList> {
  const res = await callAdmin<{ users?: UserAccount[]; unlinked_accounts?: UnlinkedAuthAccount[] }>({ action: 'list' })
  return Object.assign(Array.isArray(res.users) ? res.users : [], {
    unlinkedAccounts: Array.isArray(res.unlinked_accounts) ? res.unlinked_accounts : [],
  })
}

export async function createUser(input: {
  fullName: string
  email: string
  password: string
  role: UserRole
}): Promise<void> {
  await callAdmin({
    action: 'create',
    full_name: input.fullName,
    email: input.email,
    password: input.password,
    role: input.role,
  })
}

export async function updateUser(input: { id: string; fullName: string; role: UserRole }): Promise<void> {
  await callAdmin({ action: 'update', id: input.id, full_name: input.fullName, role: input.role })
}

export async function setUserActive(id: string, active: boolean): Promise<void> {
  await callAdmin({ action: 'set_active', id, active })
}

export async function resetUserPassword(id: string, password: string): Promise<void> {
  await callAdmin({ action: 'reset_password', id, password })
}

export async function deleteUser(id: string): Promise<void> {
  await callAdmin({ action: 'delete', id })
}
