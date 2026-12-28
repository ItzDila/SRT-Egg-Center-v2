import { useState } from 'react'
import { motion } from 'motion/react'
import { ArrowLeft, CheckCircle2, Download, Loader2, Share2, X } from 'lucide-react'
import { useFeedback } from '../context/FeedbackContext'
import { createPayment, fetchPaymentReceipt } from '../lib/collections'
import { downloadPaymentPdf, sharePaymentPdf } from '../lib/collectionPdf'
import type { OutstandingCustomer, PaymentMethod, PaymentReceipt } from '../types/collections'
import { formatLkr, todayColomboDate } from '../types/masterData'

type Step = 'entry' | 'review' | 'success'

export function CollectPaymentModal({
  customer,
  onClose,
  onSaved,
}: {
  customer: OutstandingCustomer
  onClose: () => void
  onSaved?: () => void
}) {
  const { confirm, notify } = useFeedback()
  const [step, setStep] = useState<Step>('entry')
  const [paymentUuid] = useState(() => crypto.randomUUID())

  const [amount, setAmount] = useState(String(customer.balance))
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [reference, setReference] = useState('')
  const [chequeDate, setChequeDate] = useState(todayColomboDate())
  const [note, setNote] = useState('')

  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [receipt, setReceipt] = useState<PaymentReceipt | null>(null)
  const [shareNote, setShareNote] = useState<string | null>(null)

  const numericAmount = Number(amount || 0)

  async function handleRequestClose() {
    if (saving) return
    if (step !== 'success' && (amount !== String(customer.balance) || reference.trim() || note.trim())) {
      const ok = await confirm({
        title: 'Discard payment?',
        message: 'Close without saving this payment?',
        confirmLabel: 'Discard',
        cancelLabel: 'Keep editing',
        tone: 'danger',
      })
      if (!ok) return
    }
    onClose()
  }

  function goToReview() {
    setError(null)
    if (!numericAmount || Number.isNaN(numericAmount) || numericAmount <= 0) {
      setError('Enter an amount greater than zero.')
      return
    }
    if (numericAmount > customer.balance) {
      setError(`Amount cannot be more than the balance due (${formatLkr(customer.balance)}).`)
      return
    }
    if (method === 'cheque') {
      if (!reference.trim()) {
        setError('Enter the cheque number.')
        return
      }
      if (!chequeDate) {
        setError('Select the cheque date.')
        return
      }
    }
    setStep('review')
  }

  async function handleConfirmSave() {
    if (saving) return
    setSaving(true)
    setError(null)
    try {
      const id = await createPayment({
        id: paymentUuid,
        customerId: customer.id,
        amount: numericAmount,
        method,
        reference,
        chequeDate: method === 'cheque' ? chequeDate : null,
        note,
      })
      const fullReceipt = await fetchPaymentReceipt(id)
      setReceipt(fullReceipt)
      setStep('success')
      notify('success', `Payment ${fullReceipt.receipt_number} saved.`)
      onSaved?.()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save payment.'
      setError(msg)
      notify('error', msg)
    } finally {
      setSaving(false)
    }
  }

  async function handleShare() {
    if (!receipt) return
    setShareNote(null)
    try {
      const res = await sharePaymentPdf(receipt)
      if (res === 'downloaded') {
        setShareNote('PDF downloaded so you can attach it in WhatsApp.')
      }
    } catch {
      setShareNote('Could not open share sheet. Use Download PDF instead.')
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.14 }}
      role="dialog"
      aria-modal="true"
      aria-label={`Collect payment from ${customer.name}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 sm:p-4"
    >
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 14, scale: 0.98 }}
        transition={{ duration: 0.16 }}
        className="flex h-full w-full flex-col bg-emerald-50 text-emerald-950 sm:h-auto sm:max-h-[92vh] sm:max-w-lg sm:rounded-2xl sm:border sm:border-emerald-900/15 sm:shadow-xl dark:bg-slate-950 dark:text-slate-100 sm:dark:border-slate-800"
      >
        <div className="flex items-center justify-between gap-2 border-b border-emerald-900/15 bg-white px-4 py-3 sm:rounded-t-2xl dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2">
            {step === 'review' && (
              <button
                type="button"
                disabled={saving}
                onClick={() => setStep('entry')}
                aria-label="Back"
                className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-emerald-900/20 bg-emerald-50 dark:border-slate-700 dark:bg-slate-800"
              >
                <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
            <h2 className="text-xl font-bold">
              {step === 'entry' && 'Collect payment'}
              {step === 'review' && 'Review payment'}
              {step === 'success' && 'Payment saved'}
            </h2>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleRequestClose()}
            aria-label="Close"
            className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-emerald-900/20 bg-emerald-50 dark:border-slate-700 dark:bg-slate-800"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {error && (
            <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-base font-semibold text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
              {error}
            </p>
          )}

          {step === 'entry' && (
            <>
              <div className="rounded-2xl border border-emerald-900/15 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <p className="text-lg font-bold">{customer.name}</p>
                <p className="mt-1 text-base text-emerald-900/80 dark:text-slate-300">
                  Balance due: <strong className="text-emerald-800 dark:text-emerald-400">{formatLkr(customer.balance)}</strong>
                </p>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label htmlFor="collect-amount" className="text-sm font-semibold">
                    Amount received (LKR)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null)
                      setAmount(String(customer.balance))
                    }}
                    className="min-h-10 rounded-lg bg-amber-400 px-3 text-sm font-bold text-emerald-950"
                  >
                    Full amount
                  </button>
                </div>
                <input
                  id="collect-amount"
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => {
                    setError(null)
                    setAmount(e.target.value)
                  }}
                  className="min-h-14 w-full rounded-xl border border-emerald-900/25 bg-white px-4 text-xl font-bold dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              <div>
                <p className="mb-1.5 text-sm font-semibold">Method</p>
                <div className="grid grid-cols-3 gap-2">
                  {(['cash', 'bank', 'cheque'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setError(null)
                        setMethod(m)
                      }}
                      className={`min-h-12 rounded-xl border text-base font-bold capitalize ${
                        method === m
                          ? 'border-emerald-800 bg-emerald-800 text-white'
                          : 'border-emerald-900/20 bg-white text-emerald-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              {method === 'cheque' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-sm font-semibold">Cheque number</label>
                    <input
                      type="text"
                      required
                      value={reference}
                      onChange={(e) => setReference(e.target.value)}
                      placeholder="e.g. 458210"
                      className="min-h-12 w-full rounded-xl border border-emerald-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-semibold">Cheque date</label>
                    <input
                      type="date"
                      required
                      value={chequeDate}
                      onChange={(e) => setChequeDate(e.target.value)}
                      className="min-h-12 w-full rounded-xl border border-emerald-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              )}

              {method === 'bank' && (
                <div>
                  <label className="mb-1 block text-sm font-semibold">Bank reference (optional)</label>
                  <input
                    type="text"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="Transfer ref"
                    className="min-h-12 w-full rounded-xl border border-emerald-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-sm font-semibold">Note (optional)</label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional note"
                  className="min-h-12 w-full rounded-xl border border-emerald-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
            </>
          )}

          {step === 'review' && (
            <div className="space-y-3 rounded-2xl border border-emerald-900/15 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-lg font-bold">{customer.name}</p>
              <div className="space-y-2 border-t border-emerald-900/10 pt-3 text-base dark:border-slate-800">
                <div className="flex justify-between">
                  <span>Previous Balance</span>
                  <strong>{formatLkr(customer.balance)}</strong>
                </div>
                <div className="flex justify-between text-emerald-800 dark:text-emerald-400">
                  <span>Amount Paid ({method})</span>
                  <strong>{formatLkr(numericAmount)}</strong>
                </div>
                {method === 'cheque' && (
                  <div className="flex justify-between text-sm text-emerald-900/80 dark:text-slate-300">
                    <span>Cheque</span>
                    <span>{reference} ({chequeDate})</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-emerald-900/10 pt-2 text-lg font-extrabold dark:border-slate-800">
                  <span>Remaining Balance</span>
                  <span>{formatLkr(Math.max(0, customer.balance - numericAmount))}</span>
                </div>
              </div>
            </div>
          )}

          {step === 'success' && receipt && (
            <div className="space-y-4">
              <div className="flex flex-col items-center gap-2 rounded-2xl border border-emerald-400 bg-white p-6 text-center dark:border-emerald-700 dark:bg-slate-900">
                <CheckCircle2 className="h-12 w-12 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <h3 className="text-xl font-bold">{receipt.receipt_number}</h3>
                <p className="text-base text-emerald-900/80 dark:text-slate-300">
                  {receipt.customer_name} • Paid <strong>{formatLkr(receipt.amount)}</strong>
                </p>
                <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-400">
                  Remaining balance: {formatLkr(receipt.new_balance)}
                </p>
              </div>

              {shareNote && (
                <p role="status" className="rounded-xl bg-amber-50 p-3 text-center text-sm font-semibold text-amber-950 dark:bg-amber-950 dark:text-amber-200">
                  {shareNote}
                </p>
              )}

              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => downloadPaymentPdf(receipt)}
                  className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-emerald-800 px-5 text-lg font-bold text-white"
                >
                  <Download className="h-5 w-5" aria-hidden="true" />
                  <span>Download PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleShare()}
                  className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl border border-emerald-900/20 bg-white px-5 text-lg font-bold text-emerald-950 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  <Share2 className="h-5 w-5" aria-hidden="true" />
                  <span>Share</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {step === 'entry' && (
          <div className="border-t border-emerald-900/15 bg-white p-4 sm:rounded-b-2xl dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={goToReview}
              className="min-h-14 w-full rounded-xl bg-emerald-800 px-5 text-lg font-bold text-white"
            >
              Review payment
            </button>
          </div>
        )}

        {step === 'review' && (
          <div className="border-t border-emerald-900/15 bg-white p-4 sm:rounded-b-2xl dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleConfirmSave()}
              className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-emerald-800 px-5 text-lg font-bold text-white disabled:opacity-60"
            >
              {saving ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                  <span>Saving payment...</span>
                </>
              ) : (
                <span>Confirm &amp; save payment</span>
              )}
            </button>
          </div>
        )}
      </motion.div>
    </motion.div>
  )
}
