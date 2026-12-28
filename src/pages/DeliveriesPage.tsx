import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { ArrowLeft, Ban, CheckCircle2, Download, PlusCircle, Search, Share2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Modal } from '../components/Modal'
import { NewDeliveryModal } from '../components/NewDeliveryModal'
import { EmptyState, ErrorState, LoadingState } from '../components/PageState'
import { useAuth } from '../context/AuthContext'
import { useFeedback } from '../context/FeedbackContext'
import { fetchDeliveriesList, fetchDeliveryReceipt, voidDelivery } from '../lib/deliveries'
import { downloadDeliveryPdf, shareDeliveryPdf } from '../lib/deliveryPdf'
import type { DeliveryListRow } from '../types/deliveries'
import { colomboDateOf, formatColomboDateTime, formatLkr } from '../types/masterData'

export function DeliveriesPage({ backTo }: { backTo?: string }) {
  const { profile } = useAuth()
  const { confirm, notify } = useFeedback()
  const isOwner = profile?.role === 'owner'

  const [rows, setRows] = useState<DeliveryListRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'voided'>('all')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [newOpen, setNewOpen] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  // Void modal (owner only)
  const [voidTarget, setVoidTarget] = useState<DeliveryListRow | null>(null)
  const [voidReason, setVoidReason] = useState('')
  const [voidError, setVoidError] = useState<string | null>(null)
  const [voiding, setVoiding] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setRows(await fetchDeliveriesList())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load deliveries.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false
      if (isOwner) {
        const day = colomboDateOf(r.delivered_at)
        if (fromDate && day < fromDate) return false
        if (toDate && day > toDate) return false
      }
      if (!q) return true
      return (
        r.delivery_number.toLowerCase().includes(q) ||
        r.customer_name.toLowerCase().includes(q) ||
        r.driver_name.toLowerCase().includes(q)
      )
    })
  }, [rows, search, statusFilter, isOwner, fromDate, toDate])

  const hasFilters = Boolean(search.trim() || statusFilter !== 'all' || fromDate || toDate)

  async function handleDownload(id: string) {
    setBusyId(id)
    try {
      const receipt = await fetchDeliveryReceipt(id)
      downloadDeliveryPdf(receipt)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate PDF.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleShare(id: string) {
    setBusyId(id)
    try {
      const receipt = await fetchDeliveryReceipt(id)
      const res = await shareDeliveryPdf(receipt)
      if (res === 'downloaded') {
        setNotice('PDF downloaded so you can attach it to share.')
      }
    } catch {
      setNotice('Could not open share sheet. Use PDF button instead.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleVoid(e: FormEvent) {
    e.preventDefault()
    if (!voidTarget) return
    setVoidError(null)
    if (!voidReason.trim()) {
      setVoidError('Enter a reason to void this delivery.')
      return
    }
    const ok = await confirm({
      title: `Void ${voidTarget.delivery_number}?`,
      message: 'This will return all items to stock and remove this delivery from the shop balance.',
      confirmLabel: 'Void delivery',
      tone: 'danger',
    })
    if (!ok) return
    setVoiding(true)
    try {
      await voidDelivery(voidTarget.id, voidReason)
      setVoidTarget(null)
      notify('success', `${voidTarget.delivery_number} voided and stock returned.`)
      await load()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not void delivery.'
      setVoidError(msg)
      notify('error', msg)
    } finally {
      setVoiding(false)
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-4 border-brand-400 pb-3">
        <div className="flex items-center gap-3">
          {backTo && (
            <Link
              to={backTo}
              aria-label="Go back"
              className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-brand-900/20 bg-white text-brand-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </Link>
          )}
          <div>
            <h1 className="text-2xl font-bold text-brand-950 dark:text-white">
              {isOwner ? 'Deliveries' : 'My deliveries'}
            </h1>
            <p className="text-sm text-brand-900/80 dark:text-slate-300">
              {isOwner ? 'All deliveries across staff' : 'Deliveries you recorded'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setNewOpen(true)}
          className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-emerald-800 px-4 py-3 text-base font-bold text-white shadow-xs"
        >
          <PlusCircle className="h-5 w-5" aria-hidden="true" />
          <span>New delivery</span>
        </button>
      </div>

      {notice && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-brand-400 bg-brand-100 p-3 text-base font-semibold text-brand-950 dark:border-brand-700 dark:bg-brand-950 dark:text-brand-100">
          <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-3.5 left-3.5 h-5 w-5 text-brand-900/50 dark:text-slate-400" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search number, shop, or driver"
            aria-label="Search deliveries"
            className="min-h-12 w-full rounded-xl border border-brand-900/20 bg-white py-2.5 pr-4 pl-11 text-base dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
        </div>
        <select
          aria-label="Filter status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'completed' | 'voided')}
          className="min-h-12 rounded-xl border border-brand-900/20 bg-white px-3 text-base font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-white"
        >
          <option value="all">All</option>
          <option value="completed">Completed</option>
          <option value="voided">Voided</option>
        </select>
      </div>

      {isOwner && (
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase text-brand-900/70 dark:text-slate-400">
              From date
            </span>
            <input
              type="date"
              aria-label="From date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-brand-900/20 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase text-brand-900/70 dark:text-slate-400">
              To date
            </span>
            <input
              type="date"
              aria-label="To date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-brand-900/20 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </label>
        </div>
      )}

      {loading ? (
        <LoadingState message="Loading deliveries..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={hasFilters ? 'No deliveries match these filters' : 'No deliveries yet'}
          description={
            hasFilters
              ? 'Clear or change the search, status, or date filters to see more deliveries.'
              : 'Tap New delivery to record a delivery to a shop.'
          }
          actionLabel={hasFilters ? undefined : 'New delivery'}
          onAction={hasFilters ? undefined : () => setNewOpen(true)}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((d) => (
            <article
              key={d.id}
              className={`rounded-2xl border bg-white p-4 shadow-xs dark:bg-slate-900 ${
                d.status === 'voided'
                  ? 'border-red-300 opacity-75 dark:border-red-900/50'
                  : 'border-brand-900/15 dark:border-slate-800'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className={d.status === 'voided' ? 'line-through' : ''}>
                  <p className="text-xs font-bold uppercase tracking-wide text-brand-700 dark:text-brand-400">
                    {d.delivery_number}
                  </p>
                  <h2 className="text-lg font-bold text-brand-950 dark:text-white">
                    {d.customer_name}
                  </h2>
                  <p className="text-sm text-brand-900/80 dark:text-slate-300">
                    {formatColomboDateTime(d.delivered_at)} • {d.driver_name}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-lg font-extrabold text-brand-800 dark:text-brand-400">
                    {formatLkr(d.total)}
                  </p>
                  <p className="text-xs text-brand-900/75 dark:text-slate-400">
                    Bal: {formatLkr(d.new_balance)}
                  </p>
                </div>
              </div>

              {d.status === 'voided' && (
                <p className="mt-2 text-sm font-semibold text-red-700 dark:text-red-400">
                  Voided: {d.void_reason ?? 'No reason recorded'}
                  {d.voided_by_name ? ` • by ${d.voided_by_name}` : ''}
                  {d.voided_at ? ` • ${formatColomboDateTime(d.voided_at)}` : ''}
                </p>
              )}

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busyId === d.id}
                  onClick={() => void handleDownload(d.id)}
                  className="inline-flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl border border-brand-900/20 bg-brand-50 px-3 text-sm font-semibold text-brand-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>PDF</span>
                </button>
                <button
                  type="button"
                  disabled={busyId === d.id}
                  onClick={() => void handleShare(d.id)}
                  className="inline-flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl border border-brand-900/20 bg-white px-3 text-sm font-semibold text-brand-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                  <span>Share</span>
                </button>
                {isOwner && d.status === 'completed' && (
                  <button
                    type="button"
                    onClick={() => {
                      setVoidTarget(d)
                      setVoidReason('')
                      setVoidError(null)
                    }}
                    className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-red-300 bg-red-50 px-3 text-sm font-semibold text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200"
                  >
                    <Ban className="h-4 w-4" aria-hidden="true" />
                    <span>Void</span>
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {newOpen && (
        <NewDeliveryModal
          onClose={() => setNewOpen(false)}
          onSaved={() => void load()}
        />
      )}

      {voidTarget && (
        <Modal title={`Void ${voidTarget.delivery_number}`} onClose={() => setVoidTarget(null)}>
          <form onSubmit={(e) => void handleVoid(e)} className="space-y-4">
            {voidError && (
              <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800 dark:bg-red-950 dark:text-red-200">
                {voidError}
              </p>
            )}
            <p className="text-sm text-brand-900/80 dark:text-slate-300">
              Voiding returns all items to stock and removes this delivery from the shop balance.
            </p>
            <div>
              <label className="mb-1 block text-sm font-semibold">Reason (required)</label>
              <input
                type="text"
                required
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="Shop closed or wrong entry"
                className="min-h-12 w-full rounded-xl border border-brand-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={voiding}
              className="min-h-14 w-full rounded-xl bg-red-700 px-5 text-lg font-bold text-white disabled:opacity-60"
            >
              {voiding ? 'Voiding...' : 'Confirm void delivery'}
            </button>
          </form>
        </Modal>
      )}
    </section>
  )
}
