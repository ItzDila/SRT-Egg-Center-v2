export type UserRole = 'owner' | 'delivery'

export interface Profile {
  id: string
  full_name: string
  role: UserRole
  active: boolean
  created_at: string
  updated_at: string
}

export type AuthStatus = 'loading' | 'unauthenticated' | 'authenticated'
