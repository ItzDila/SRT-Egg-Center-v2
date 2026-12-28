import { UserRound } from 'lucide-react'
import type { UserRole } from '../types/auth'

/** Initials shown in a user's avatar: first + last name, or one letter for a single name. */
export function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return ''
  const first = Array.from(parts[0])[0] ?? ''
  const last = parts.length > 1 ? Array.from(parts[parts.length - 1])[0] ?? '' : ''
  return `${first}${last}`.toUpperCase()
}

const SIZE_CLASS = {
  sm: 'h-9 w-9 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-12 w-12 text-base',
} as const

const TONE_CLASS = {
  owner:
    'bg-brand-100 text-brand-800 ring-brand-900/10 dark:bg-brand-950 dark:text-brand-300 dark:ring-brand-700/40',
  delivery:
    'bg-emerald-100 text-emerald-800 ring-emerald-900/10 dark:bg-emerald-950 dark:text-emerald-300 dark:ring-emerald-700/40',
  inactive:
    'bg-slate-100 text-slate-600 ring-slate-900/10 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
} as const

export function UserAvatar({
  name,
  role,
  active = true,
  size = 'md',
}: {
  name: string
  role: UserRole
  active?: boolean
  size?: keyof typeof SIZE_CLASS
}) {
  const initials = initialsFromName(name)
  const tone = !active ? TONE_CLASS.inactive : role === 'owner' ? TONE_CLASS.owner : TONE_CLASS.delivery

  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full font-bold uppercase tracking-wide ring-1 ${SIZE_CLASS[size]} ${tone}`}
    >
      {initials || <UserRound className="h-1/2 w-1/2" />}
    </span>
  )
}
