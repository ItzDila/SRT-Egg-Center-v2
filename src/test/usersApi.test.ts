import { describe, expect, it, vi } from 'vitest'

const invoke = vi.hoisted(() => vi.fn())
const refreshSession = vi.hoisted(() => vi.fn())

vi.mock('../lib/supabase', () => ({
  getSupabaseClient: () => ({
    functions: { invoke },
    auth: { refreshSession },
  }),
}))

import { fetchUsers, setUserActive } from '../lib/users'

describe('admin-users API errors', () => {
  it('refreshes an expired session and retries the user list once', async () => {
    refreshSession.mockResolvedValueOnce({ data: { session: { access_token: 'fresh' } }, error: null })
    invoke
      .mockResolvedValueOnce({
        data: null,
        error: {
          message: 'Edge Function returned a non-2xx status code',
          context: { status: 401, json: async () => ({ error: 'Your session has expired.' }) },
        },
      })
      .mockResolvedValueOnce({ data: { users: [], unlinked_accounts: [] }, error: null })

    await expect(fetchUsers()).resolves.toHaveLength(0)
    expect(refreshSession).toHaveBeenCalledOnce()
    expect(invoke).toHaveBeenCalledTimes(2)
  })

  it('shows the readable JSON message returned by the Edge Function', async () => {
    invoke.mockResolvedValueOnce({
      data: null,
      error: {
        message: 'Edge Function returned a non-2xx status code',
        context: {
          status: 409,
          json: async () => ({
            error: 'At least one active owner is required. Make another user an owner first.',
          }),
        },
      },
    })

    await expect(setUserActive('11111111-2222-3333-4444-555555555555', false)).rejects.toThrow(
      'At least one active owner is required. Make another user an owner first.'
    )
  })

  it('includes the HTTP status when Supabase returns a non-JSON gateway response', async () => {
    invoke.mockResolvedValueOnce({
      data: null,
      error: {
        message: 'Edge Function returned a non-2xx status code',
        context: { status: 502, json: async () => { throw new Error('invalid json') } },
      },
    })

    await expect(setUserActive('11111111-2222-3333-4444-555555555555', false)).rejects.toThrow(
      'User management request failed with HTTP 502.'
    )
  })

})
