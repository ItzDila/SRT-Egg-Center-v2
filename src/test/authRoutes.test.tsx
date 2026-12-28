import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '../App'
import { AuthContext, type AuthContextValue } from '../context/AuthContext'
import type { Profile } from '../types/auth'

function renderWithAuth(authOverrides: Partial<AuthContextValue>, initialRoute = '/') {
  const value: AuthContextValue = {
    status: 'unauthenticated',
    session: null,
    profile: null,
    error: null,
    clearError: vi.fn(),
    signIn: vi.fn(async () => ({ ok: true })),
    signOut: vi.fn(async () => {}),
    refreshProfile: vi.fn(async () => {}),
    ...authOverrides,
  }

  return render(
    <AuthContext.Provider value={value}>
      <MemoryRouter initialEntries={[initialRoute]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthContext.Provider>
  )
}

const ownerProfile: Profile = {
  id: 'owner-1',
  full_name: 'Saman Owner',
  role: 'owner',
  active: true,
  created_at: '2026-12-28T00:00:00Z',
  updated_at: '2026-12-28T00:00:00Z',
}

const deliveryProfile: Profile = {
  id: 'delivery-1',
  full_name: 'Kamal Driver',
  role: 'delivery',
  active: true,
  created_at: '2026-12-28T00:00:00Z',
  updated_at: '2026-12-28T00:00:00Z',
}

describe('Step 1 Auth & Role Routing', () => {
  it('Test 1a: owner lands on the owner Stats dashboard with owner bottom nav', () => {
    renderWithAuth(
      { status: 'authenticated', profile: ownerProfile },
      '/'
    )

    expect(screen.getByRole('heading', { name: 'Stats' })).toBeInTheDocument()
    const mobileNav = screen.getByRole('navigation', { name: 'Owner navigation' })
    expect(mobileNav).toBeInTheDocument()
    expect(within(mobileNav).getByRole('link', { name: 'Deliver' })).toBeInTheDocument()
    expect(within(mobileNav).getByRole('link', { name: 'Collect' })).toBeInTheDocument()
    expect(within(mobileNav).getByRole('link', { name: 'Stock' })).toBeInTheDocument()
    expect(within(mobileNav).getByRole('link', { name: 'More' })).toBeInTheDocument()
  })

  it('Test 1b: delivery lands on the delivery dashboard with New delivery and My deliveries', () => {
    renderWithAuth(
      { status: 'authenticated', profile: deliveryProfile },
      '/'
    )

    expect(screen.getByRole('heading', { name: 'Morning Delivery' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New delivery' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'My deliveries' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Owner navigation' })).not.toBeInTheDocument()
  })

  it('Test 2: delivery typing an owner URL (/owner/stats or /owner/suppliers) is redirected to /delivery', () => {
    renderWithAuth(
      { status: 'authenticated', profile: deliveryProfile },
      '/owner/suppliers'
    )

    expect(screen.getByRole('heading', { name: 'Morning Delivery' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Suppliers' })).not.toBeInTheDocument()
  })

  it('Test 4: logged-out users see only the login page even when visiting protected URLs', () => {
    renderWithAuth(
      { status: 'unauthenticated', profile: null },
      '/owner/stats'
    )

    expect(screen.getByRole('heading', { name: 'SRT Egg Center' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Stats' })).not.toBeInTheDocument()
  })

  it('Inactive user is redirected to login even if a profile object is present', () => {
    renderWithAuth(
      { status: 'authenticated', profile: { ...deliveryProfile, active: false } },
      '/delivery'
    )

    expect(screen.getByRole('heading', { name: 'SRT Egg Center' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  })
})
