import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  Clock,
  Edit3,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Power,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Truck,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from 'lucide-react'
import { Modal } from '../../components/Modal'
import { EmptyState, ErrorState, LoadingState } from '../../components/PageState'
import { UserAvatar } from '../../components/UserAvatar'
import { useAuth } from '../../context/AuthContext'
import { useFeedback } from '../../context/FeedbackContext'
import { translate, useLanguage } from '../../context/LanguageContext'
import {
  createUser,
  deleteUser,
  fetchUsers,
  resetUserPassword,
  setUserActive,
  updateUser,
} from '../../lib/users'
import type { UserAccount, UserRole } from '../../types/auth'
import { formatColomboDateTime } from '../../types/masterData'

const ROLE_LABEL: Record<UserRole, string> = { owner: 'Owner', delivery: 'Delivery' }

function roleSummary(role: UserRole): string {
  return role === 'owner'
    ? 'Owner — sees Stats, Deliver, Collect, Stock, Suppliers, Customers, Users'
    : 'Delivery — can only create and view their own deliveries'
}

export function UsersPage() {
  const { profile } = useAuth()
  const { language } = useLanguage()
  const { confirm, notify } = useFeedback()
  const myId = profile?.id ?? ''

  const [users, setUsers] = useState<UserAccount[]>([])
  const [unlinkedAccounts, setUnlinkedAccounts] = useState<NonNullable<Awaited<ReturnType<typeof fetchUsers>>['unlinkedAccounts']>>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [addOpen, setAddOpen] = useState(false)
  const [editing, setEditing] = useState<UserAccount | null>(null)
  const [pwTarget, setPwTarget] = useState<UserAccount | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await fetchUsers()
      setUsers(result)
      setUnlinkedAccounts(result.unlinkedAccounts ?? [])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load users.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return users
    return users.filter(
      (u) =>
        u.full_name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        ROLE_LABEL[u.role].toLowerCase().includes(q)
    )
  }, [users, search])

  const activeOwners = useMemo(() => users.filter((u) => u.role === 'owner' && u.active).length, [users])
  const activeCount = useMemo(() => users.filter((u) => u.active).length, [users])
  const ownerCount = useMemo(() => users.filter((u) => u.role === 'owner').length, [users])
  const deliveryCount = useMemo(() => users.filter((u) => u.role === 'delivery').length, [users])

  async function handleToggleActive(user: UserAccount) {
    const next = !user.active
    setActionError(null)
    if (!next) {
      if (user.id === myId) {
        setActionError('You cannot deactivate your own account.')
        return
      }
      if (user.role === 'owner' && activeOwners <= 1) {
        setActionError('At least one active owner is required. Make another user an owner first.')
        return
      }
    }
    const ok = await confirm({
      title: next ? `Reactivate ${user.full_name}?` : `Deactivate ${user.full_name}?`,
      message: next
        ? 'They will be able to sign in again with their email and password.'
        : 'They are blocked from reading or saving anything right away, and an open app signs out at its next check. Their history is kept.',
      confirmLabel: next ? 'Reactivate' : 'Deactivate',
      tone: next ? 'primary' : 'danger',
    })
    if (!ok) return
    setBusyId(user.id)
    try {
      await setUserActive(user.id, next)
      notify('success', `${user.full_name} ${next ? 'reactivated' : 'deactivated'}.`)
      await load()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not update the user.'
      setActionError(msg)
      notify('error', msg)
    } finally {
      setBusyId(null)
    }
  }

  async function handleDelete(user: UserAccount) {
    setActionError(null)
    if (user.id === myId) {
      setActionError('You cannot delete your own account.')
      return
    }
    const ok = await confirm({
      title: `Delete ${user.full_name} permanently?`,
      message:
        'This removes their login completely. It only works when they have no deliveries, payments, purchases, or stock records. If they have records, deactivate them instead to keep the history.',
      confirmLabel: 'Delete user',
      tone: 'danger',
    })
    if (!ok) return
    setBusyId(user.id)
    try {
      await deleteUser(user.id)
      notify('success', `${user.full_name} deleted.`)
      await load()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not delete the user.'
      setActionError(msg)
      notify('error', msg)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-brand-900/10 pb-5 dark:border-slate-800">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-700 dark:text-brand-300">{translate('Workspace administration', language)}</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-brand-950 dark:text-white">{translate('Users', language)}</h1>
          <p className="mt-1 text-sm text-brand-900/70 dark:text-slate-300">
            {translate('Manage access and account security for your team.', language)}
          </p>
        </div>
        <div className="flex w-full gap-2 sm:w-auto">
          <button type="button" onClick={() => void load()} disabled={loading} aria-label={translate('Refresh users', language)} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-brand-900/15 bg-white px-3 text-sm font-semibold text-brand-900 transition hover:bg-brand-50 disabled:opacity-50 sm:px-4 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /><span className="hidden sm:inline">{translate('Refresh', language)}</span>
          </button>
          <button type="button" onClick={() => setAddOpen(true)} className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-900 sm:flex-none">
            <UserPlus className="h-4 w-4" aria-hidden="true" /><span>{translate('Add user', language)}</span>
          </button>
        </div>
      </div>

      {unlinkedAccounts.length > 0 && !loading && !error && (
        <div role="status" className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          <div className="flex items-start gap-3"><ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /><div><p className="font-bold">{unlinkedAccounts.length} Supabase login{unlinkedAccounts.length === 1 ? '' : 's'} missing an app profile</p><p className="mt-1">These Auth accounts cannot sign into this app until they have a matching row in <code className="rounded bg-amber-100 px-1 dark:bg-amber-900/60">public.profiles</code>.</p><ul className="mt-2 space-y-2">{unlinkedAccounts.map((account) => <li key={account.id} className="rounded-lg bg-amber-100/70 px-3 py-2 dark:bg-amber-900/30"><span className="block break-all font-semibold">{account.email}</span><code className="mt-0.5 block break-all text-xs opacity-75">{account.id}</code></li>)}</ul><p className="mt-2 text-xs">Match the login ID in Supabase SQL Editor using the repair steps in the project setup guide.</p></div></div>
        </div>
      )}

      {!loading && !error && users.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <UserSummary icon={Users} label="Total users" value={users.length} />
          <UserSummary icon={UserCheck} label="Active" value={activeCount} tone="green" />
          <UserSummary icon={ShieldCheck} label="Owners" value={ownerCount} tone="brand" />
          <UserSummary icon={Truck} label="Delivery" value={deliveryCount} tone="green" />
        </div>
      )}

      {actionError && (
        <p
          role="alert"
          className="rounded-xl border border-red-300 bg-red-50 p-3 text-base font-semibold text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          {actionError}
        </p>
      )}

      <div className="relative rounded-2xl border border-brand-900/10 bg-white p-2 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <Search
          className="pointer-events-none absolute top-3.5 left-3.5 h-5 w-5 text-brand-900/50 dark:text-slate-400"
          aria-hidden="true"
        />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, email, or role"
          aria-label="Search users"
          className="min-h-12 w-full rounded-xl border border-transparent bg-transparent py-2.5 pr-4 pl-11 text-base outline-none placeholder:text-slate-400 focus:border-brand-400 focus:ring-2 focus:ring-brand-400/20 dark:text-white"
        />
      </div>

      {loading ? (
        <LoadingState message="Loading users..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={search.trim() ? 'No users match your search' : 'No users yet'}
          description={
            search.trim()
              ? 'Try a different name, email, or role.'
              : 'Tap Add user to create the first login.'
          }
          actionLabel={search.trim() ? undefined : 'Add user'}
          onAction={search.trim() ? undefined : () => setAddOpen(true)}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((u) => {
            const isSelf = u.id === myId
            const isLastActiveOwner = u.role === 'owner' && u.active && activeOwners <= 1
            const busy = busyId === u.id
            return (
              <article
                key={u.id}
                className={`rounded-2xl border bg-white p-4 shadow-xs dark:bg-slate-900 ${
                  u.active
                    ? 'border-brand-900/15 dark:border-slate-800'
                    : 'border-red-300 opacity-80 dark:border-red-900/50'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <UserAvatar name={u.full_name} role={u.role} active={u.active} size="lg" />
                    <div className="min-w-0">
                      <h2 className="text-lg font-bold text-brand-950 dark:text-white">
                        {u.full_name}
                      </h2>
                      <p className="break-all text-sm text-brand-900/80 dark:text-slate-300">{u.email}</p>
                      <p className="mt-1 flex items-center gap-1 text-xs text-brand-900/70 dark:text-slate-400">
                        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {u.last_sign_in_at
                            ? `Last sign in: ${formatColomboDateTime(u.last_sign_in_at)}`
                            : 'Never signed in'}
                        </span>
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold uppercase ${
                        u.role === 'owner'
                          ? 'bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-200'
                          : 'bg-brand-100 text-brand-950 dark:bg-brand-950 dark:text-brand-200'
                      }`}
                    >
                      {u.role === 'owner' ? (
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {ROLE_LABEL[u.role]}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold uppercase ${
                        u.active
                          ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200'
                          : 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200'
                      }`}
                    >
                      {u.active ? (
                        <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {u.active ? 'Active' : 'Disabled'}
                    </span>
                    {isSelf && (
                      <span className="rounded-lg bg-slate-100 px-2 py-1 text-xs font-bold uppercase text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        You
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setEditing(u)}
                    className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-brand-900/20 bg-brand-50 px-3 text-sm font-semibold text-brand-950 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <Edit3 className="h-4 w-4" aria-hidden="true" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setPwTarget(u)}
                    className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-brand-900/20 bg-white px-3 text-sm font-semibold text-brand-950 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <KeyRound className="h-4 w-4" aria-hidden="true" />
                    <span>Reset password</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy || isSelf}
                    title={isSelf ? 'You cannot deactivate your own account' : undefined}
                    onClick={() => void handleToggleActive(u)}
                    className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-brand-900/20 bg-white px-3 text-sm font-semibold text-brand-950 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <Power className="h-4 w-4" aria-hidden="true" />
                    <span>{u.active ? 'Deactivate' : 'Reactivate'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy || isSelf}
                    title={isSelf ? 'You cannot delete your own account' : undefined}
                    onClick={() => void handleDelete(u)}
                    className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-red-300 bg-red-50 px-3 text-sm font-semibold text-red-800 disabled:opacity-50 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    <span>Delete</span>
                  </button>
                </div>

                {isLastActiveOwner && (
                  <p className="mt-2 flex items-start gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                    <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Last active owner — cannot be deactivated or demoted.</span>
                  </p>
                )}
              </article>
            )
          })}
        </div>
      )}

      <div className="rounded-2xl border border-brand-900/10 bg-white p-4 text-sm text-brand-900/80 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
        <p className="flex items-center gap-2 font-bold text-brand-950 dark:text-white">
          <Info className="h-4 w-4 text-brand-700 dark:text-brand-400" aria-hidden="true" />
          <span>How accounts work</span>
        </p>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          <li>Deactivate is always the safe choice — the person is blocked and signed out, and their history stays.</li>
          <li>Delete permanently removes a login. It only works when the user has no deliveries, payments, purchases, or stock records.</li>
          <li>There is always at least one active owner. You cannot demote, deactivate, or delete yourself.</li>
        </ul>
      </div>

      {addOpen && (
        <AddUserModal
          onClose={() => setAddOpen(false)}
          onCreated={(name) => {
            setAddOpen(false)
            notify('success', `${name} can now sign in.`)
            void load()
          }}
        />
      )}

      {editing && (
        <EditUserModal
          user={editing}
          isSelf={editing.id === myId}
          onClose={() => setEditing(null)}
          onSaved={(name) => {
            setEditing(null)
            notify('success', `${name} updated.`)
            void load()
          }}
        />
      )}

      {pwTarget && (
        <ResetPasswordModal
          user={pwTarget}
          onClose={() => setPwTarget(null)}
          onDone={(name) => {
            setPwTarget(null)
            notify('success', `Password reset for ${name}. Give them the new password.`)
          }}
        />
      )}
    </section>
  )
}

function RolePicker({
  value,
  onChange,
  disabled = false,
}: {
  value: UserRole
  onChange: (role: UserRole) => void
  disabled?: boolean
}) {
  const options: Array<{ role: UserRole; label: string; hint: string }> = [
    { role: 'owner', label: 'Owner', hint: 'Sees and manages everything' },
    { role: 'delivery', label: 'Delivery', hint: 'Only creates and views own deliveries' },
  ]
  return (
    <div className="grid grid-cols-2 gap-2">
      {options.map((opt) => {
        const selected = value === opt.role
        return (
          <button
            key={opt.role}
            type="button"
            aria-pressed={selected}
            disabled={disabled}
            onClick={() => onChange(opt.role)}
            className={`min-h-16 rounded-xl border px-3 py-2 text-left disabled:opacity-60 ${
              selected
                ? 'border-brand-800 bg-brand-800 text-white'
                : 'border-brand-900/20 bg-white text-brand-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
            }`}
          >
            <span className="flex items-center gap-1.5 text-base font-bold">
              {opt.role === 'owner' ? (
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Truck className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{opt.label}</span>
            </span>
            <span className={`mt-0.5 block text-xs ${selected ? 'text-brand-50' : 'text-brand-900/70 dark:text-slate-300'}`}>
              {opt.hint}
            </span>
          </button>
        )
      })}
    </div>
  )
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete = 'new-password',
}: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  autoComplete?: string
}) {
  const [visible, setVisible] = useState(false)
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          required
          minLength={8}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="At least 8 characters"
          className="min-h-12 min-w-0 flex-1 rounded-xl border border-brand-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          className="inline-flex min-h-12 min-w-12 items-center justify-center gap-1.5 rounded-xl border border-brand-900/25 bg-brand-50 px-3 text-sm font-semibold text-brand-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        >
          {visible ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
          <span>{visible ? 'Hide' : 'Show'}</span>
        </button>
      </div>
    </div>
  )
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function AddUserModal({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (fullName: string) => void
}) {
  const { confirm } = useFeedback()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<UserRole>('delivery')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setFormError(null)
    const name = fullName.trim()
    const cleanEmail = email.trim().toLowerCase()
    if (!name) {
      setFormError('Enter the full name.')
      return
    }
    if (!EMAIL_PATTERN.test(cleanEmail)) {
      setFormError('Enter a valid email address.')
      return
    }
    if (password.length < 8) {
      setFormError('Password must be at least 8 characters long.')
      return
    }
    const ok = await confirm({
      title: 'Add this user?',
      message: `${name} (${cleanEmail}) will sign in as ${roleSummary(role)}.`,
      confirmLabel: 'Add user',
    })
    if (!ok) return
    setSaving(true)
    try {
      await createUser({ fullName: name, email: cleanEmail, password, role })
      onCreated(name)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not add the user.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title="Add user" onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
        {formError && (
          <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800 dark:bg-red-950 dark:text-red-200">
            {formError}
          </p>
        )}
        <div>
          <label htmlFor="add-user-name" className="mb-1 block text-sm font-semibold">
            Full name
          </label>
          <input
            id="add-user-name"
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="e.g. Kamal Perera"
            className="min-h-12 w-full rounded-xl border border-brand-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </div>
        <div>
          <label htmlFor="add-user-email" className="mb-1 block text-sm font-semibold">
            Email
          </label>
          <input
            id="add-user-email"
            type="email"
            inputMode="email"
            autoComplete="off"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
            className="min-h-12 w-full rounded-xl border border-brand-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </div>
        <PasswordField id="add-user-password" label="Password" value={password} onChange={setPassword} />
        <p className="text-xs text-brand-900/75 dark:text-slate-400">
          Write down the email and password and give them to the user. They can sign in right away.
        </p>
        <div>
          <span className="mb-1 block text-sm font-semibold">Role</span>
          <RolePicker value={role} onChange={setRole} />
        </div>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-emerald-800 px-5 text-lg font-bold text-white disabled:opacity-60"
        >
          <UserPlus className="h-5 w-5" aria-hidden="true" />
          <span>{saving ? 'Adding user...' : 'Add user'}</span>
        </button>
      </form>
    </Modal>
  )
}

function EditUserModal({
  user,
  isSelf,
  onClose,
  onSaved,
}: {
  user: UserAccount
  isSelf: boolean
  onClose: () => void
  onSaved: (fullName: string) => void
}) {
  const { confirm } = useFeedback()
  const [fullName, setFullName] = useState(user.full_name)
  const [role, setRole] = useState<UserRole>(user.role)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setFormError(null)
    const name = fullName.trim()
    if (!name) {
      setFormError('Enter the full name.')
      return
    }
    const roleChanged = role !== user.role
    const ok = await confirm({
      title: `Save changes for ${user.full_name}?`,
      message: roleChanged
        ? `${name} will now be ${roleSummary(role)}.`
        : `Save the new name for this user?`,
      confirmLabel: 'Save changes',
    })
    if (!ok) return
    setSaving(true)
    try {
      await updateUser({ id: user.id, fullName: name, role })
      onSaved(name)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save the user.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title={`Edit ${user.full_name}`} onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
        {formError && (
          <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800 dark:bg-red-950 dark:text-red-200">
            {formError}
          </p>
        )}
        <div>
          <label htmlFor="edit-user-name" className="mb-1 block text-sm font-semibold">
            Full name
          </label>
          <input
            id="edit-user-name"
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="min-h-12 w-full rounded-xl border border-brand-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </div>
        <div>
          <span className="mb-1 block text-sm font-semibold">Role</span>
          <RolePicker value={role} onChange={setRole} disabled={isSelf} />
          {isSelf && (
            <p className="mt-1 text-xs text-brand-900/75 dark:text-slate-400">
              You cannot change your own role. Ask another owner.
            </p>
          )}
        </div>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-emerald-800 px-5 text-lg font-bold text-white disabled:opacity-60"
        >
          <Save className="h-5 w-5" aria-hidden="true" />
          <span>{saving ? 'Saving...' : 'Save changes'}</span>
        </button>
      </form>
    </Modal>
  )
}

function ResetPasswordModal({
  user,
  onClose,
  onDone,
}: {
  user: UserAccount
  onClose: () => void
  onDone: (fullName: string) => void
}) {
  const { confirm } = useFeedback()
  const [password, setPassword] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setFormError(null)
    if (password.length < 8) {
      setFormError('Password must be at least 8 characters long.')
      return
    }
    const ok = await confirm({
      title: `Reset password for ${user.full_name}?`,
      message: 'Their old password will stop working immediately. Give them the new password.',
      confirmLabel: 'Reset password',
      tone: 'danger',
    })
    if (!ok) return
    setSaving(true)
    try {
      await resetUserPassword(user.id, password)
      onDone(user.full_name)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not reset the password.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title={`Reset password: ${user.full_name}`} onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
        {formError && (
          <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800 dark:bg-red-950 dark:text-red-200">
            {formError}
          </p>
        )}
        <p className="text-sm text-brand-900/80 dark:text-slate-300">
          Set a new password for {user.email}. Write it down and give it to {user.full_name}.
        </p>
        <PasswordField id="reset-user-password" label="New password" value={password} onChange={setPassword} />
        <button
          type="submit"
          disabled={saving}
          className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-emerald-800 px-5 text-lg font-bold text-white disabled:opacity-60"
        >
          <KeyRound className="h-5 w-5" aria-hidden="true" />
          <span>{saving ? 'Resetting...' : 'Reset password'}</span>
        </button>
      </form>
    </Modal>
  )
}

function UserSummary({
  icon: Icon,
  label,
  value,
  tone = 'brand',
}: {
  icon: typeof Users
  label: string
  value: number
  tone?: 'brand' | 'green'
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-brand-900/15 bg-white p-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
          tone === 'green'
            ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
            : 'bg-brand-50 text-brand-800 dark:bg-brand-950 dark:text-brand-300'
        }`}
      >
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <span className="min-w-0">
        <span className="block text-xl font-extrabold leading-tight text-brand-950 dark:text-white">{value}</span>
        <span className="block text-xs font-semibold text-brand-900/75 dark:text-slate-300">{label}</span>
      </span>
    </div>
  )
}

