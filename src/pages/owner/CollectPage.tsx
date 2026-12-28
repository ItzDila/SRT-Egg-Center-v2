import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Ban, Download, HandCoins, Search, Share2 } from 'lucide-react'
import { CollectPaymentModal } from '../../components/CollectPaymentModal'
import { Modal } from '../../components/Modal'
import { EmptyState, ErrorState, LoadingState } from '../../components/PageState'
import { useFeedback } from '../../context/FeedbackContext'
import {
  fetchOutstandingCustomers,
  fetchPaymentReceipt,
  fetchRecentPayments,
  voidPayment,
} from '../../lib/collections'
import { downloadPaymentPdf, sharePaymentPdf } from '../../lib/collectionPdf'
import type { OutstandingCustomer, PaymentListRow } from '../../types/collections'
import { formatColomboDateTime, formatLkr } from '../../types/masterData'

export function CollectPage() {
  const { confirm, notify } = useFeedback()
  const [outstanding, setOutstanding] = useState<OutstandingCustomer[]>([])
  const [payments, setPayments] = useState<PaymentListRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [tab, setTab] = useState<'due' | 'history'>('due')

  const [selectedCustomer, setSelectedCustomer] = useState<OutstandingCustomer | null>(null)
  const [voidTarget, setVoidTarget] = useState<PaymentListRow | null>(null)
  const [voidReason, setVoidReason] = useState('')
  const [voidError, setVoidError] = useState<string | null>(null)
  const [voiding, setVoiding] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [dueList, payList] = await Promise.all([
        fetchOutstandingCustomers(),
        fetchRecentPayments(),
      ])
      setOutstanding(dueList)
      setPayments(payList)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load collections.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const totalOutstanding = useMemo(
    () => Math.round(outstanding.reduce((sum, c) => sum + c.balance, 0) * 100) / 100,
    [outstanding]
  )

  const filteredDue = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return outstanding
    return outstanding.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.address.toLowerCase().includes(q)
    )
  }, [outstanding, search])

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return payments
    return payments.filter(
      (p) =>
        p.receipt_number.toLowerCase().includes(q) ||
        p.customer_name.toLowerCase().includes(q) ||
        p.reference.toLowerCase().includes(q)
    )
  }, [payments, search])

  async function handleDownload(id: string) {
    try {
      const receipt = await fetchPaymentReceipt(id)
      downloadPaymentPdf(receipt)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not generate PDF.')
    }
  }

  async function handleShare(id: string) {
    try {
      const receipt = await fetchPaymentReceipt(id)
      const res = await sharePaymentPdf(receipt)
      if (res === 'downloaded') {
        notify('success', 'PDF downloaded so you can attach it to share.')
      }
    } catch {
      notify('error', 'Could not open share sheet. Use PDF button instead.')
    }
  }

  async function handleVoid(e: FormEvent) {
    e.preventDefault()
    if (!voidTarget) return
    setVoidError(null)
    if (!voidReason.trim()) {
      setVoidError('Enter a reason (e.g. Returned cheque or Wrong amount).')
      return
    }
    const ok = await confirm({
      title: `Void ${voidTarget.receipt_number}?`,
      message: `This will restore ${formatLkr(voidTarget.amount)} to ${voidTarget.customer_name}'s balance.`,
      confirmLabel: 'Void payment',
      tone: 'danger',
    })
    if (!ok) return
    setVoiding(true)
    try {
      await voidPayment(voidTarget.id, voidReason)
      setVoidTarget(null)
      notify('success', `${voidTarget.receipt_number} voided and balance restored.`)
      await load()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not void payment.'
      setVoidError(msg)
      notify('error', msg)
    } finally {
      setVoiding(false)
    }
  }

  return (
    <section className="space-y-4">
      <div className="border-b-4 border-brand-400 pb-3">
        <h1 className="text-2xl font-bold text-brand-950 dark:text-white">Collect</h1>
        <p className="text-sm text-brand-900/80 dark:text-slate-300">
          Total outstanding: <strong className="text-base text-brand-800 dark:text-brand-400">{formatLkr(totalOutstanding)}</strong>
        </p>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute top-3.5 left-3.5 h-5 w-5 text-brand-900/50 dark:text-slate-400" aria-hidden="true" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search shop, receipt number, or cheque"
          aria-label="Search collections"
          className="min-h-12 w-full rounded-xl border border-brand-900/20 bg-white py-2.5 pr-4 pl-11 text-base dark:border-slate-700 dark:bg-slate-900 dark:text-white"
        />
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setTab('due')}
          className={`min-h-12 flex-1 rounded-xl px-4 text-base font-bold ${
            tab === 'due'
              ? 'bg-brand-800 text-white'
              : 'border border-brand-900/20 bg-white text-brand-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
          }`}
        >
          Due shops ({outstanding.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('history')}
          className={`min-h-12 flex-1 rounded-xl px-4 text-base font-bold ${
            tab === 'history'
              ? 'bg-brand-800 text-white'
              : 'border border-brand-900/20 bg-white text-brand-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
          }`}
        >
          Payments ({payments.length})
        </button>
      </div>

      {loading ? (
        <LoadingState message="Loading collections..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : tab === 'due' ? (
        filteredDue.length === 0 ? (
          <EmptyState title="No money due" description="All shop balances are settled." />
        ) : (
          <div className="space-y-2.5">
            {filteredDue.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedCustomer(c)}
                className="flex min-h-18 w-full items-center justify-between gap-3 rounded-2xl border border-brand-900/15 bg-white p-4 text-left shadow-xs transition-transform active:scale-[0.99] dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="min-w-0">
                  <p className="truncate text-lg font-bold text-brand-950 dark:text-white">{c.name}</p>
                  <p className="text-sm text-brand-900/75 dark:text-slate-300">
                    {c.oldest_delivery_at
                      ? `Oldest: ${formatColomboDateTime(c.oldest_delivery_at)}`
                      : 'Opening balance'}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="text-lg font-extrabold text-brand-800 dark:text-brand-400">
                    {formatLkr(c.balance)}
                  </span>
                  <HandCoins className="h-5 w-5 text-brand-700 dark:text-brand-400" aria-hidden="true" />
                </div>
              </button>
            ))}
          </div>
        )
      ) : filteredPayments.length === 0 ? (
        <EmptyState title="No payments yet" description="Recorded payments will appear here." />
      ) : (
        <div className="space-y-3">
          {filteredPayments.map((p) => (
            <article
              key={p.id}
              className={`rounded-2xl border bg-white p-4 shadow-xs dark:bg-slate-900 ${
                p.status === 'voided'
                  ? 'border-red-300 opacity-75 dark:border-red-900/50'
                  : 'border-brand-900/15 dark:border-slate-800'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className={p.status === 'voided' ? 'line-through' : ''}>
                  <p className="text-xs font-bold uppercase text-brand-700 dark:text-brand-400">
                    {p.receipt_number} • {p.method}
                    {p.reference ? ` (${p.reference})` : ''}
                  </p>
                  <h2 className="text-lg font-bold text-brand-950 dark:text-white">{p.customer_name}</h2>
                  <p className="text-sm text-brand-900/75 dark:text-slate-300">
                    {formatColomboDateTime(p.paid_at)}
                  </p>
                </div>
                <p className="text-lg font-extrabold text-brand-800 dark:text-brand-400">
                  {formatLkr(p.amount)}
                </p>
              </div>
              {p.status === 'voided' && (
                <p className="mt-2 text-sm font-semibold text-red-700 dark:text-red-400">
                  Voided: {p.void_reason ?? 'No reason recorded'}
                  {p.voided_by_name ? ` • by ${p.voided_by_name}` : ''}
                  {p.voided_at ? ` • ${formatColomboDateTime(p.voided_at)}` : ''}
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownload(p.id)}
                  className="inline-flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl border border-brand-900/20 bg-brand-50 px-3 text-sm font-semibold text-brand-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleShare(p.id)}
                  className="inline-flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl border border-brand-900/20 bg-white px-3 text-sm font-semibold text-brand-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                  <span>Share</span>
                </button>
                {p.status === 'completed' && (
                  <button
                    type="button"
                    onClick={() => {
                      setVoidTarget(p)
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

      {selectedCustomer && (
        <CollectPaymentModal
          customer={selectedCustomer}
          onClose={() => setSelectedCustomer(null)}
          onSaved={() => void load()}
        />
      )}

      {voidTarget && (
        <Modal title={`Void ${voidTarget.receipt_number}`} onClose={() => setVoidTarget(null)}>
          <form onSubmit={(e) => void handleVoid(e)} className="space-y-4">
            {voidError && (
              <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800 dark:bg-red-950 dark:text-red-200">
                {voidError}
              </p>
            )}
            <p className="text-sm text-brand-900/80 dark:text-slate-300">
              Use this for a returned cheque or wrong entry. The amount will be added back to the shop balance.
            </p>
            <div>
              <label className="mb-1 block text-sm font-semibold">Reason (required)</label>
              <input
                type="text"
                required
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="Returned cheque or wrong amount"
                className="min-h-12 w-full rounded-xl border border-brand-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={voiding}
              className="min-h-14 w-full rounded-xl bg-red-700 px-5 text-lg font-bold text-white disabled:opacity-60"
            >
              {voiding ? 'Voiding...' : 'Confirm void payment'}
            </button>
          </form>
        </Modal>
      )}
    </section>
  )
}
