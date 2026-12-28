import { describe, expect, it, vi } from 'vitest'

const invoke = vi.hoisted(() => vi.fn())

vi.mock('../lib/supabase', () => ({
  getSupabaseClient: () => ({ functions: { invoke } }),
}))

import { setUserActive } from '../lib/users'

describe('admin-users API errors', () => {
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
