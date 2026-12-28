export type UserRole = 'owner' | 'delivery'

export interface Profile {
  id: string
  full_name: string
  role: UserRole
  active: boolean
  created_at: string
  updated_at: string
}

export interface UserAccount extends Profile {
  email: string
  last_sign_in_at: string | null
}

export interface UnlinkedAuthAccount {
  id: string
  email: string
  created_at: string
}

export type AuthStatus = 'loading' | 'unauthenticated' | 'authenticated'
