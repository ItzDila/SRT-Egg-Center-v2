import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '../App'
import { AuthContext, AuthProvider, useAuth, type AuthContextValue } from '../context/AuthContext'
import * as usersApi from '../lib/users'
import { UsersPage } from '../pages/owner/UsersPage'
import type { Profile, UserAccount } from '../types/auth'
import {
  RuleError,
  assertCanManageUsers,
  assertCanChangeRole,
  assertCanDelete,
  assertCanSetActive,
  isUuid,
  validateEmail,
  validateFullName,
  validatePassword,
  validateRole,
} from '../../supabase/functions/admin-users/rules'

vi.mock('../lib/users', () => ({
  fetchUsers: vi.fn(),
  createUser: vi.fn(),
  updateUser: vi.fn(),
  setUserActive: vi.fn(),
  resetUserPassword: vi.fn(),
  deleteUser: vi.fn(),
}))

const mockSupabase = vi.hoisted(() => ({
  auth: {
    getSession: vi.fn(),
    onAuthStateChange: vi.fn(),
    signInWithPassword: vi.fn(),
    signOut: vi.fn(),
  },
  from: vi.fn(),
}))

vi.mock('../lib/supabase', () => ({
  isSupabaseConfigured: true,
  getSupabaseClient: () => mockSupabase,
}))

const ownerProfile: Profile = {
  id: 'owner-1',
  full_name: 'Saman Owner',
  role: 'owner',
  active: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

const driverProfile: Profile = {
  id: 'delivery-2',
  full_name: 'Kamal Driver',
  role: 'delivery',
  active: true,
  created_at: '2026-01-02T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

const ownerAccount: UserAccount = {
  ...ownerProfile,
  email: 'saman@example.com',
  last_sign_in_at: null,
}

const driverAccount: UserAccount = {
  ...driverProfile,
  email: 'kamal@example.com',
  last_sign_in_at: '2026-12-27T10:00:00Z',
}

function authValue(profile: Profile | null, status: AuthContextValue['status']): AuthContextValue {
  return {
    status,
    session: null,
    profile,
    error: null,
    clearError: vi.fn(),
    signIn: vi.fn(async () => ({ ok: true })),
    signOut: vi.fn(async () => {}),
    refreshProfile: vi.fn(async () => {}),
  }
}

function renderUsersPage() {
  return render(
    <AuthContext.Provider value={authValue(ownerProfile, 'authenticated')}>
      <UsersPage />
    </AuthContext.Provider>
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(usersApi.fetchUsers).mockResolvedValue([ownerAccount, driverAccount])
  mockSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null })
  mockSupabase.auth.onAuthStateChange.mockReturnValue({
    data: { subscription: { unsubscribe: vi.fn() } },
  })
  mockSupabase.auth.signOut.mockResolvedValue({ error: null })
})

describe('Step 1 Users screen and admin-users rules', () => {
  it('lists users and protects yourself and the last active owner', async () => {
    renderUsersPage()

    expect(await screen.findByRole('heading', { name: 'Kamal Driver' })).toBeInTheDocument()
    expect(screen.getByText('saman@example.com')).toBeInTheDocument()
    expect(screen.getByText('kamal@example.com')).toBeInTheDocument()

    const selfCard = screen.getByRole('heading', { name: 'Saman Owner' }).closest('article')
    expect(selfCard).not.toBeNull()
    expect(within(selfCard as HTMLElement).getByRole('button', { name: 'Deactivate' })).toBeDisabled()
    expect(within(selfCard as HTMLElement).getByRole('button', { name: 'Delete' })).toBeDisabled()
    expect(within(selfCard as HTMLElement).getByText(/Last active owner/)).toBeInTheDocument()

    const driverCard = screen.getByRole('heading', { name: 'Kamal Driver' }).closest('article') as HTMLElement
    expect(within(driverCard).getByRole('button', { name: 'Deactivate' })).toBeEnabled()
    expect(within(driverCard).getByRole('button', { name: 'Delete' })).toBeEnabled()
  })

  it('adds a new user through the admin function', async () => {
    vi.mocked(usersApi.createUser).mockResolvedValue(undefined)
    renderUsersPage()
    await screen.findByRole('heading', { name: 'Kamal Driver' })

    fireEvent.click(screen.getByRole('button', { name: 'Add user' }))
    const dialog = screen.getByRole('dialog', { name: 'Add user' })
    fireEvent.change(within(dialog).getByLabelText('Full name'), { target: { value: 'Nimal Perera' } })
    fireEvent.change(within(dialog).getByLabelText('Email'), { target: { value: 'Nimal@Example.com' } })
    fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'strong-pass-1' } })
    fireEvent.click(within(dialog).getByRole('button', { name: /^Owner/ }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add user' }))

    await waitFor(() =>
      expect(usersApi.createUser).toHaveBeenCalledWith({
        fullName: 'Nimal Perera',
        email: 'nimal@example.com',
        password: 'strong-pass-1',
        role: 'owner',
      })
    )
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add user' })).not.toBeInTheDocument())
  })

  it('deactivates another user and refreshes the list', async () => {
    vi.mocked(usersApi.setUserActive).mockResolvedValue(undefined)
    renderUsersPage()
    await screen.findByRole('heading', { name: 'Kamal Driver' })

    const driverCard = screen.getByRole('heading', { name: 'Kamal Driver' }).closest('article') as HTMLElement
    fireEvent.click(within(driverCard).getByRole('button', { name: 'Deactivate' }))

    await waitFor(() => expect(usersApi.setUserActive).toHaveBeenCalledWith('delivery-2', false))
    await waitFor(() => expect(usersApi.fetchUsers).toHaveBeenCalledTimes(2))
    await screen.findByRole('heading', { name: 'Kamal Driver' })
    const refreshedCard = screen.getByRole('heading', { name: 'Kamal Driver' }).closest('article') as HTMLElement
    await waitFor(() => expect(within(refreshedCard).getByRole('button', { name: 'Deactivate' })).toBeEnabled())
  })

  it('reactivates an inactive delivery user', async () => {
    vi.mocked(usersApi.fetchUsers).mockResolvedValue([ownerAccount, { ...driverAccount, active: false }])
    vi.mocked(usersApi.setUserActive).mockResolvedValue(undefined)
    renderUsersPage()
    await screen.findByRole('heading', { name: 'Kamal Driver' })

    const driverCard = screen.getByRole('heading', { name: 'Kamal Driver' }).closest('article') as HTMLElement
    fireEvent.click(within(driverCard).getByRole('button', { name: 'Reactivate' }))

    await waitFor(() => expect(usersApi.setUserActive).toHaveBeenCalledWith('delivery-2', true))
  })

  it('edits a user name and role', async () => {
    vi.mocked(usersApi.updateUser).mockResolvedValue(undefined)
    renderUsersPage()
    await screen.findByRole('heading', { name: 'Kamal Driver' })

    const driverCard = screen.getByRole('heading', { name: 'Kamal Driver' }).closest('article') as HTMLElement
    fireEvent.click(within(driverCard).getByRole('button', { name: 'Edit' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit Kamal Driver' })
    fireEvent.change(within(dialog).getByLabelText('Full name'), { target: { value: 'Kamal Perera' } })
    fireEvent.click(within(dialog).getByRole('button', { name: /^Owner/ }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(usersApi.updateUser).toHaveBeenCalledWith({
      id: 'delivery-2', fullName: 'Kamal Perera', role: 'owner',
    }))
  })

  it('resets a user password', async () => {
    vi.mocked(usersApi.resetUserPassword).mockResolvedValue(undefined)
    renderUsersPage()
    await screen.findByRole('heading', { name: 'Kamal Driver' })

    const driverCard = screen.getByRole('heading', { name: 'Kamal Driver' }).closest('article') as HTMLElement
    fireEvent.click(within(driverCard).getByRole('button', { name: 'Reset password' }))
    const dialog = screen.getByRole('dialog', { name: 'Reset password: Kamal Driver' })
    fireEvent.change(within(dialog).getByLabelText('New password'), { target: { value: 'new-secret-123' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset password' }))

    await waitFor(() => expect(usersApi.resetUserPassword).toHaveBeenCalledWith('delivery-2', 'new-secret-123'))
  })

  it('refuses permanent delete when the user has business history and explains why', async () => {
    vi.mocked(usersApi.deleteUser).mockRejectedValue(
      new Error(
        'This user has delivery, payment, purchase, or stock records, so they cannot be deleted. Deactivate the account instead — history must be kept.'
      )
    )
    renderUsersPage()
    await screen.findByRole('heading', { name: 'Kamal Driver' })

    const driverCard = screen.getByRole('heading', { name: 'Kamal Driver' }).closest('article') as HTMLElement
    fireEvent.click(within(driverCard).getByRole('button', { name: 'Delete' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Deactivate the account instead')
    expect(usersApi.deleteUser).toHaveBeenCalledWith('delivery-2')
  })

  it('deletes a user with no business history after confirmation', async () => {
    vi.mocked(usersApi.deleteUser).mockResolvedValue(undefined)
    renderUsersPage()
    await screen.findByRole('heading', { name: 'Kamal Driver' })

    const driverCard = screen.getByRole('heading', { name: 'Kamal Driver' }).closest('article') as HTMLElement
    fireEvent.click(within(driverCard).getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(usersApi.deleteUser).toHaveBeenCalledWith('delivery-2'))
    await waitFor(() => expect(usersApi.fetchUsers).toHaveBeenCalledTimes(2))
  })

  it('routes owners to the Users screen and blocks delivery users from it', async () => {
    const ownerView = render(
      <AuthContext.Provider value={authValue(ownerProfile, 'authenticated')}>
        <MemoryRouter initialEntries={['/owner/users']}>
          <AppRoutes />
        </MemoryRouter>
      </AuthContext.Provider>
    )
    expect(await screen.findByRole('heading', { name: 'Users' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Users' })).toBeInTheDocument()
    ownerView.unmount()

    render(
      <AuthContext.Provider value={authValue(driverProfile, 'authenticated')}>
        <MemoryRouter initialEntries={['/owner/users']}>
          <AppRoutes />
        </MemoryRouter>
      </AuthContext.Provider>
    )
    expect(await screen.findByRole('heading', { name: 'Morning Delivery' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Users' })).not.toBeInTheDocument()
  })

  it('Test 5: a deactivated user is signed out and sees the exact disabled message', async () => {
    const inactive: Profile = { ...driverProfile, active: false }
    mockSupabase.auth.signInWithPassword.mockResolvedValue({
      data: { session: { access_token: 'token', user: { id: 'delivery-2' } } },
      error: null,
    })
    mockSupabase.from.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: () => Promise.resolve({ data: inactive, error: null }),
        }),
      }),
    })

    function Probe() {
      const { status, error, signIn } = useAuth()
      return (
        <div>
          <span data-testid="status">{status}</span>
          <span data-testid="error">{error ?? ''}</span>
          <button type="button" onClick={() => void signIn('kamal@example.com', 'secret-pass-1')}>
            do-signin
          </button>
        </div>
      )
    }

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    )
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'))

    fireEvent.click(screen.getByRole('button', { name: 'do-signin' }))

    await waitFor(() =>
      expect(screen.getByTestId('error').textContent).toBe('Account disabled. Contact the owner.')
    )
    expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated')
    expect(mockSupabase.auth.signOut).toHaveBeenCalled()
  })

  it('signs out an already open session when the profile is deactivated on a later check', async () => {
    mockSupabase.auth.getSession.mockResolvedValue({
      data: { session: { access_token: 'token', user: { id: 'delivery-2' } } },
      error: null,
    })
    let profileReads = 0
    mockSupabase.from.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => {
            profileReads += 1
            return Promise.resolve({
              data: profileReads === 1 ? driverProfile : { active: false },
              error: null,
            })
          },
        }),
      }),
    }))

    function Probe() {
      const { status, error } = useAuth()
      return (
        <div>
          <span data-testid="status">{status}</span>
          <span data-testid="error">{error ?? ''}</span>
        </div>
      )
    }

    // The active-session check effect registers its listeners and 60s timer after the
    // authenticated render; wait for that effect before firing focus.
    const intervalSpy = vi.spyOn(window, 'setInterval')
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    )
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'))
    await waitFor(() => expect(intervalSpy).toHaveBeenCalled())
    intervalSpy.mockRestore()
    expect(profileReads).toBe(1)

    act(() => {
      window.dispatchEvent(new Event('focus'))
    })

    await waitFor(() =>
      expect(screen.getByTestId('error').textContent).toBe('Account disabled. Contact the owner.')
    )
    expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated')
    expect(profileReads).toBe(2)
    expect(mockSupabase.auth.signOut).toHaveBeenCalled()
  })

  it('Edge Function rules refuse self changes, last-owner loss, and history deletion', () => {
    const me = { id: 'owner-1', role: 'owner' as const, active: true }
    const otherOwner = { id: 'owner-2', role: 'owner' as const, active: true }
    const driver = { id: 'delivery-2', role: 'delivery' as const, active: true }

    expect(() => assertCanManageUsers('delivery', true)).toThrow('Only an active owner can manage users.')
    expect(() => assertCanManageUsers('owner', false)).toThrow('Only an active owner can manage users.')
    expect(() => assertCanManageUsers('owner', true)).not.toThrow()

    expect(() => assertCanChangeRole('owner-1', me, 'delivery', 1)).toThrow('You cannot change your own role.')
    expect(() => assertCanChangeRole('owner-1', otherOwner, 'delivery', 0)).toThrow(
      'At least one active owner is required'
    )
    expect(() => assertCanChangeRole('owner-1', otherOwner, 'delivery', 1)).not.toThrow()
    expect(() => assertCanChangeRole('owner-1', driver, 'owner', 1)).not.toThrow()

    expect(() => assertCanSetActive('owner-1', me, false, 1)).toThrow('You cannot deactivate your own account.')
    expect(() => assertCanSetActive('owner-1', otherOwner, false, 0)).toThrow(
      'At least one active owner is required'
    )
    expect(() => assertCanSetActive('owner-1', driver, false, 1)).not.toThrow()
    expect(() => assertCanSetActive('owner-1', otherOwner, false, 1)).not.toThrow()

    expect(() => assertCanDelete('owner-1', me, false, 1)).toThrow('You cannot delete your own account.')
    expect(() => assertCanDelete('owner-1', otherOwner, false, 0)).toThrow(
      'At least one active owner is required'
    )
    expect(() => assertCanDelete('owner-1', otherOwner, true, 1)).toThrow('Deactivate the account instead')
    try {
      assertCanDelete('owner-1', driver, true, 1)
      throw new Error('expected delete refusal')
    } catch (err) {
      expect(err).toBeInstanceOf(RuleError)
      expect((err as RuleError).status).toBe(409)
    }
    expect(() => assertCanDelete('owner-1', driver, false, 1)).not.toThrow()

    expect(isUuid('11111111-2222-3333-4444-555555555555')).toBe(true)
    expect(isUuid(' 11111111-2222-3333-4444-555555555555 ')).toBe(true)
    expect(isUuid('owner-1')).toBe(false)
    expect(isUuid('not a uuid')).toBe(false)
    expect(isUuid(null)).toBe(false)

    expect(validateFullName('  Nimal   Perera ')).toBe('Nimal Perera')
    expect(() => validateFullName('   ')).toThrow('Enter the full name.')
    expect(validateEmail(' Nimal@Example.com ')).toBe('nimal@example.com')
    expect(() => validateEmail('not-an-email')).toThrow('Enter a valid email address.')
    expect(validatePassword('12345678')).toBe('12345678')
    expect(() => validatePassword('1234567')).toThrow('at least 8 characters')
    expect(validateRole('owner')).toBe('owner')
    expect(validateRole('delivery')).toBe('delivery')
    expect(() => validateRole('admin')).toThrow('Role must be owner or delivery.')
  })
})
