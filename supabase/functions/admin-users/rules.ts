// Pure validation and owner-safety rules for user management.
// Shared by the admin-users Edge Function (Deno) and the Vitest suite (Node).

export type UserRole = 'owner' | 'delivery'

export interface UserTarget {
  id: string
  role: UserRole
  active: boolean
}

export class RuleError extends Error {
  status: number

  constructor(message: string, status = 400) {
    super(message)
    this.name = 'RuleError'
    this.status = status
  }
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** True for a canonical 36-character UUID (the id format of public.profiles). */
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value.trim())
}

export function validateFullName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''
  if (!name) throw new RuleError('Enter the full name.')
  if (name.length > 120) throw new RuleError('Full name is too long (maximum 120 characters).')
  return name
}

export function validateEmail(value: unknown): string {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw new RuleError('Enter a valid email address.')
  }
  return email
}

export function validatePassword(value: unknown): string {
  const password = typeof value === 'string' ? value : ''
  if (password.length < 8) throw new RuleError('Password must be at least 8 characters long.')
  if (password.length > 72) throw new RuleError('Password must be 72 characters or fewer.')
  return password
}

export function validateRole(value: unknown): UserRole {
  if (value === 'owner' || value === 'delivery') return value
  throw new RuleError('Role must be owner or delivery.')
}

/** Only an active owner may use any admin-users action. */
export function assertCanManageUsers(role: unknown, active: unknown): asserts role is 'owner' {
  if (role !== 'owner' || active !== true) {
    throw new RuleError('Only an active owner can manage users.', 403)
  }
}

/**
 * An owner may edit names, but:
 * - nobody can change their own role
 * - the last active owner cannot be demoted
 */
export function assertCanChangeRole(
  callerId: string,
  target: UserTarget,
  nextRole: UserRole,
  otherActiveOwners: number
): void {
  if (nextRole === target.role) return
  if (target.id === callerId) throw new RuleError('You cannot change your own role.')
  if (target.role === 'owner' && target.active && nextRole !== 'owner' && otherActiveOwners < 1) {
    throw new RuleError('At least one active owner is required. Make another user an owner first.')
  }
}

/**
 * Owners can deactivate or reactivate accounts, but:
 * - nobody can deactivate themselves
 * - the last active owner cannot be deactivated
 */
export function assertCanSetActive(
  callerId: string,
  target: UserTarget,
  nextActive: boolean,
  otherActiveOwners: number
): void {
  if (nextActive === target.active) return
  if (nextActive) return
  if (target.id === callerId) throw new RuleError('You cannot deactivate your own account.')
  if (target.role === 'owner' && otherActiveOwners < 1) {
    throw new RuleError('At least one active owner is required. Make another user an owner first.')
  }
}

/**
 * Accounts can be permanently deleted only when they have no business history.
 * Business records must never lose the user who created or voided them.
 */
export function assertCanDelete(
  callerId: string,
  target: UserTarget,
  hasBusinessRecords: boolean,
  otherActiveOwners: number
): void {
  if (target.id === callerId) throw new RuleError('You cannot delete your own account.')
  if (target.role === 'owner' && target.active && otherActiveOwners < 1) {
    throw new RuleError('At least one active owner is required. Make another user an owner first.')
  }
  if (hasBusinessRecords) {
    throw new RuleError(
      'This user has delivery, payment, purchase, or stock records, so they cannot be deleted. Deactivate the account instead — history must be kept.',
      409
    )
  }
}
