import { Navigate, Outlet } from 'react-router-dom'
import { homePathForRole, useAuth } from '../context/AuthContext'
import type { UserRole } from '../types/auth'
import { LoadingState } from './PageState'

export function ProtectedRoute({ allowedRoles }: { allowedRoles: UserRole[] }) {
  const { status, profile } = useAuth()

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-emerald-50 p-4">
        <div className="w-full max-w-sm">
          <LoadingState message="Checking your account..." />
        </div>
      </div>
    )
  }

  if (status !== 'authenticated' || !profile || !profile.active) {
    return <Navigate to="/login" replace />
  }

  if (!allowedRoles.includes(profile.role)) {
    return <Navigate to={homePathForRole(profile.role)} replace />
  }

  return <Outlet />
}

export function PublicOnlyRoute() {
  const { status, profile } = useAuth()

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-emerald-50 p-4">
        <div className="w-full max-w-sm">
          <LoadingState message="Opening SRT Egg Center..." />
        </div>
      </div>
    )
  }

  if (status === 'authenticated' && profile?.active) {
    return <Navigate to={homePathForRole(profile.role)} replace />
  }

  return <Outlet />
}
