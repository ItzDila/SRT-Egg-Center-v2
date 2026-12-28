import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { CheckCircle2, Edit3, Plus, Power, Search } from 'lucide-react'
import { Modal } from '../../components/Modal'
import { useFeedback } from '../../context/FeedbackContext'
import { EmptyState, ErrorState, LoadingState } from '../../components/PageState'
import { fetchSuppliers, saveSupplier, setSupplierActive } from '../../lib/masterData'
import type { Supplier } from '../../types/masterData'

export function SuppliersPage() {
  const { confirm, notify } = useFeedback()
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [showInactive, setShowInactive] = useState(false)

  const [editing, setEditing] = useState<Supplier | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setSuppliers(await fetchSuppliers())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load suppliers.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return suppliers.filter((s) => {
      if (!showInactive && !s.active) return false
      if (!q) return true
      return (
        s.name.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q) ||
        s.address.toLowerCase().includes(q)
      )
    })
  }, [suppliers, search, showInactive])

  function openNew() {
    setEditing(null)
    setName('')
    setPhone('')
    setAddress('')
    setFormError(null)
    setModalOpen(true)
  }

  function openEdit(s: Supplier) {
    setEditing(s)
    setName(s.name)
    setPhone(s.phone)
    setAddress(s.address)
    setFormError(null)
    setModalOpen(true)
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    setFormError(null)
    if (!name.trim()) {
      setFormError('Enter the supplier name.')
      return
    }
    const ok = await confirm({
      title: editing ? 'Save supplier changes?' : 'Add new supplier?',
      message: editing ? `Save changes for ${name.trim()}?` : `Add ${name.trim()} to your supplier list?`,
      confirmLabel: 'Save',
    })
    if (!ok) return
    setSaving(true)
    try {
      await saveSupplier({ id: editing?.id, name, phone, address })
      setModalOpen(false)
      notify('success', editing ? 'Supplier updated.' : 'Supplier added.')
      await load()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save supplier.'
      setFormError(msg)
      notify('error', msg)
    } finally {
      setSaving(false)
    }
  }

  async function handleToggleActive(s: Supplier) {
    const next = !s.active
    const verb = next ? 'Activate' : 'Deactivate'
    const ok = await confirm({
      title: `${verb} ${s.name}?`,
      message: next ? 'This supplier will be available for new purchases.' : 'Inactive suppliers cannot be used for new purchases.',
      confirmLabel: verb,
      tone: next ? 'primary' : 'danger',
    })
    if (!ok) return
    try {
      await setSupplierActive(s.id, next)
      notify('success', `${s.name} ${next ? 'activated' : 'deactivated'}.`)
      await load()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not update supplier.'
      setError(msg)
      notify('error', msg)
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-4 border-amber-400 pb-3">
        <div>
          <h1 className="text-2xl font-bold text-emerald-950 dark:text-white">Suppliers</h1>
          <p className="text-sm text-emerald-900/80 dark:text-slate-300">Farms and oil suppliers</p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-emerald-800 px-4 py-3 text-base font-bold text-white shadow-xs"
        >
          <Plus className="h-5 w-5" aria-hidden="true" />
          <span>Add supplier</span>
        </button>
      </div>

      {notice && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-400 bg-emerald-100 p-3 text-base font-semibold text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-100">
          <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-3.5 left-3.5 h-5 w-5 text-emerald-900/50 dark:text-slate-400" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, phone, address"
            aria-label="Search suppliers"
            className="min-h-12 w-full rounded-xl border border-emerald-900/20 bg-white py-2.5 pr-4 pl-11 text-base dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
        </div>
        <button
          type="button"
          onClick={() => setShowInactive((v) => !v)}
          className="min-h-12 rounded-xl border border-emerald-900/20 bg-white px-4 text-sm font-semibold text-emerald-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          {showInactive ? 'Hide inactive' : 'Show inactive'}
        </button>
      </div>

      {loading ? (
        <LoadingState message="Loading suppliers..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No suppliers found"
          description="Add your egg farms and oil suppliers here."
          actionLabel="Add supplier"
          onAction={openNew}
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {filtered.map((s) => (
            <article
              key={s.id}
              className={`rounded-2xl border bg-white p-4 shadow-xs dark:bg-slate-900 ${
                s.active
                  ? 'border-emerald-900/15 dark:border-slate-800'
                  : 'border-red-300 opacity-75 dark:border-red-900/50'
              }`}
            >
              <h2 className="text-lg font-bold text-emerald-950 dark:text-white">
                {s.name} {!s.active && <span className="text-sm text-red-600">(Inactive)</span>}
              </h2>
              {(s.phone || s.address) && (
                <p className="mt-1 text-sm text-emerald-900/80 dark:text-slate-300">
                  {[s.phone, s.address].filter(Boolean).join(' • ')}
                </p>
              )}
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => openEdit(s)}
                  className="inline-flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-900/20 bg-emerald-50 px-3 text-sm font-semibold text-emerald-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <Edit3 className="h-4 w-4" aria-hidden="true" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleActive(s)}
                  className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-emerald-900/20 bg-white px-3 text-sm font-semibold text-emerald-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <Power className="h-4 w-4" aria-hidden="true" />
                  <span>{s.active ? 'Deactivate' : 'Activate'}</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {modalOpen && (
        <Modal title={editing ? 'Edit supplier' : 'Add supplier'} onClose={() => setModalOpen(false)}>
          <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
            {formError && (
              <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800 dark:bg-red-950 dark:text-red-200">
                {formError}
              </p>
            )}
            <div>
              <label className="mb-1 block text-sm font-semibold">Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-emerald-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold">Phone</label>
              <input
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-emerald-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold">Address</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-emerald-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="min-h-14 w-full rounded-xl bg-emerald-800 px-5 text-lg font-bold text-white disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save supplier'}
            </button>
          </form>
        </Modal>
      )}
    </section>
  )
}
