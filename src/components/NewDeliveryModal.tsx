import { useEffect, useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { useFeedback } from '../context/FeedbackContext'
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Loader2,
  Minus,
  Plus,
  Search,
  Share2,
  Store,
  X,
} from 'lucide-react'
import { ErrorState, LoadingState } from './PageState'
import {
  createDelivery,
  fetchCustomerBalance,
  fetchDeliveryCatalog,
  fetchDeliveryCustomers,
  fetchDeliveryReceipt,
} from '../lib/deliveries'
import { downloadDeliveryPdf, shareDeliveryPdf } from '../lib/deliveryPdf'
import type {
  DeliveryCatalogItem,
  DeliveryCustomer,
  DeliveryReceipt,
} from '../types/deliveries'
import { EGGS_PER_TRAY, formatLkr, formatQty, formatStockQty } from '../types/masterData'

type Step = 'shop' | 'items' | 'review' | 'success'

const RECENT_SHOPS_KEY = 'srt-recent-shops'

function getRecentShopIds(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SHOPS_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function recordRecentShop(customerId: string) {
  try {
    const next = [customerId, ...getRecentShopIds().filter((id) => id !== customerId)].slice(0, 8)
    localStorage.setItem(RECENT_SHOPS_KEY, JSON.stringify(next))
  } catch {
    // ignore
  }
}

export function NewDeliveryModal({
  onClose,
  onSaved,
}: {
  onClose: () => void
  onSaved?: () => void
}) {
  const { confirm, notify } = useFeedback()
  const [step, setStep] = useState<Step>('shop')
  const [deliveryUuid, setDeliveryUuid] = useState(() => crypto.randomUUID())

  const [customers, setCustomers] = useState<DeliveryCustomer[]>([])
  const [loadingCustomers, setLoadingCustomers] = useState(true)
  const [customerError, setCustomerError] = useState<string | null>(null)
  const [shopSearch, setShopSearch] = useState('')
  const [selectedShop, setSelectedShop] = useState<DeliveryCustomer | null>(null)

  const [catalog, setCatalog] = useState<DeliveryCatalogItem[]>([])
  const [loadingCatalog, setLoadingCatalog] = useState(false)
  const [catalogError, setCatalogError] = useState<string | null>(null)
  const [qtyMap, setQtyMap] = useState<Record<string, string>>({})

  const [prevBalance, setPrevBalance] = useState<number>(0)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<DeliveryReceipt | null>(null)
  const [shareNote, setShareNote] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    setLoadingCustomers(true)
    fetchDeliveryCustomers()
      .then((list) => {
        if (!active) return
        setCustomers(list)
        setCustomerError(null)
      })
      .catch((err) => {
        if (!active) return
        setCustomerError(err instanceof Error ? err.message : 'Could not load shops.')
      })
      .finally(() => {
        if (active) setLoadingCustomers(false)
      })
    return () => {
      active = false
    }
  }, [])

  const orderedCustomers = useMemo(() => {
    const recentIds = getRecentShopIds()
    const recentRank = new Map(recentIds.map((id, idx) => [id, idx]))
    const q = shopSearch.trim().toLowerCase()

    return customers
      .filter((c) => {
        if (!q) return true
        return (
          c.name.toLowerCase().includes(q) ||
          c.address.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q)
        )
      })
      .sort((a, b) => {
        const ra = recentRank.get(a.id)
        const rb = recentRank.get(b.id)
        if (ra !== undefined && rb !== undefined) return ra - rb
        if (ra !== undefined) return -1
        if (rb !== undefined) return 1
        return a.name.localeCompare(b.name)
      })
  }, [customers, shopSearch])

  async function selectShop(shop: DeliveryCustomer) {
    setSelectedShop(shop)
    setStep('items')
    setLoadingCatalog(true)
    setCatalogError(null)
    setSaveError(null)
    try {
      const [items, bal] = await Promise.all([
        fetchDeliveryCatalog(shop.id),
        fetchCustomerBalance(shop.id),
      ])
      setCatalog(items)
      setPrevBalance(bal)
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Could not load products.')
    } finally {
      setLoadingCatalog(false)
    }
  }

  function updateQty(productId: string, nextVal: string) {
    setSaveError(null)
    setQtyMap((prev) => ({ ...prev, [productId]: nextVal }))
  }

  function stepQty(item: DeliveryCatalogItem, delta: number) {
    const current = Number(qtyMap[item.id] || 0)
    const stepSize = item.unit === 'eggs' ? EGGS_PER_TRAY * delta : 1 * delta
    const next = Math.max(0, Math.round((current + stepSize) * 100) / 100)
    updateQty(item.id, next === 0 ? '' : String(next))
  }

  const selectedItems = useMemo(() => {
    return catalog
      .map((item) => {
        const qty = Number(qtyMap[item.id] || 0)
        return {
          ...item,
          qty,
          lineTotal: Math.round(qty * item.sale_price * 100) / 100,
        }
      })
      .filter((it) => it.qty > 0)
  }, [catalog, qtyMap])

  const deliveryTotal = useMemo(
    () => Math.round(selectedItems.reduce((sum, it) => sum + it.lineTotal, 0) * 100) / 100,
    [selectedItems]
  )

  const hasUnsavedInput = step !== 'success' && (selectedShop !== null || selectedItems.length > 0)

  async function handleRequestClose() {
    if (saving) return
    if (hasUnsavedInput) {
      const ok = await confirm({
        title: 'Discard delivery?',
        message: 'You have unsaved items entered. Close without saving?',
        confirmLabel: 'Discard',
        cancelLabel: 'Keep editing',
        tone: 'danger',
      })
      if (!ok) return
    }
    onClose()
  }

  function goToReview() {
    setSaveError(null)
    if (selectedItems.length === 0) {
      setSaveError('Enter quantity for at least one item.')
      return
    }
    for (const item of selectedItems) {
      if (item.unit === 'eggs' && !Number.isInteger(item.qty)) {
        setSaveError('Eggs must be a whole number.')
        return
      }
      if (item.qty > item.available_qty) {
        setSaveError(`Not enough ${item.name} in stock. Only ${formatQty(item.available_qty, item.unit)} left.`)
        return
      }
    }
    setStep('review')
  }

  async function handleConfirmSave() {
    if (!selectedShop || saving) return
    setSaving(true)
    setSaveError(null)
    try {
      const created = await createDelivery({
        id: deliveryUuid,
        customerId: selectedShop.id,
        items: selectedItems.map((it) => ({ product_id: it.id, qty: it.qty })),
      })
      recordRecentShop(selectedShop.id)
      const fullReceipt = await fetchDeliveryReceipt(created.id)
      setReceipt(fullReceipt)
      setStep('success')
      notify('success', `Delivery ${fullReceipt.delivery_number} saved.`)
      onSaved?.()
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save delivery. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  function handleStartAnother() {
    setDeliveryUuid(crypto.randomUUID())
    setSelectedShop(null)
    setQtyMap({})
    setSaveError(null)
    setReceipt(null)
    setShareNote(null)
    setStep('shop')
  }

  async function handleShare() {
    if (!receipt) return
    setShareNote(null)
    try {
      const res = await shareDeliveryPdf(receipt)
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
      aria-label="New delivery"
      className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/60 sm:p-4"
    >
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 14, scale: 0.98 }}
        transition={{ duration: 0.16 }}
        className="modal-sheet flex h-full w-full flex-col bg-brand-50 text-brand-950 sm:h-auto sm:max-h-[92vh] sm:max-w-xl sm:rounded-2xl sm:border sm:border-brand-900/15 sm:shadow-xl dark:bg-slate-950 dark:text-slate-100 sm:dark:border-slate-800"
      >
        {/* Top bar */}
        <div className="flex items-center justify-between gap-2 border-b border-brand-900/15 bg-white px-4 py-3 sm:rounded-t-2xl dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2">
            {(step === 'items' || step === 'review') && (
              <button
                type="button"
                disabled={saving}
                onClick={() => setStep(step === 'review' ? 'items' : 'shop')}
                aria-label="Back"
                className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-brand-900/20 bg-brand-50 dark:border-slate-700 dark:bg-slate-800"
              >
                <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
            <h2 className="text-xl font-bold">
              {step === 'shop' && '1. Choose shop'}
              {step === 'items' && '2. Add items'}
              {step === 'review' && '3. Review delivery'}
              {step === 'success' && 'Delivery saved'}
            </h2>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleRequestClose()}
            aria-label="Close"
            className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-brand-900/20 bg-brand-50 dark:border-slate-700 dark:bg-slate-800"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {step === 'shop' && (
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute top-3.5 left-3.5 h-5 w-5 text-brand-900/50 dark:text-slate-400" aria-hidden="true" />
                <input
                  type="search"
                  value={shopSearch}
                  onChange={(e) => setShopSearch(e.target.value)}
                  placeholder="Search shop or restaurant"
                  aria-label="Search shop"
                  className="min-h-12 w-full rounded-xl border border-brand-900/20 bg-white py-2.5 pr-4 pl-11 text-base dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              {loadingCustomers ? (
                <LoadingState message="Loading shops..." />
              ) : customerError ? (
                <ErrorState message={customerError} />
              ) : orderedCustomers.length === 0 ? (
                <p className="rounded-2xl bg-white p-6 text-center text-base font-medium dark:bg-slate-900">
                  No active shops found.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {orderedCustomers.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => void selectShop(c)}
                      className="flex min-h-16 w-full items-center gap-3 rounded-2xl border border-brand-900/15 bg-white p-4 text-left shadow-xs active:scale-[0.99] transition-transform dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-800 dark:bg-brand-950 dark:text-brand-300">
                        <Store className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-lg font-bold">{c.name}</p>
                        <p className="truncate text-sm capitalize text-brand-900/75 dark:text-slate-300">
                          {c.type} {c.address ? `• ${c.address}` : ''}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {step === 'items' && selectedShop && (
            <>
              <div className="rounded-2xl border border-brand-900/15 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                <p className="text-xs font-semibold uppercase text-brand-700 dark:text-brand-400">Delivering to</p>
                <p className="text-lg font-bold">{selectedShop.name}</p>
              </div>

              {saveError && (
                <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-base font-semibold text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
                  {saveError}
                </p>
              )}

              {loadingCatalog ? (
                <LoadingState message="Loading prices and stock..." />
              ) : catalogError ? (
                <ErrorState message={catalogError} />
              ) : (
                <div className="space-y-3">
                  {catalog.map((item) => {
                    const qty = Number(qtyMap[item.id] || 0)
                    const lineTotal = Math.round(qty * item.sale_price * 100) / 100
                    return (
                      <div
                        key={item.id}
                        className="rounded-2xl border border-brand-900/15 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-lg font-bold">{item.name}</h3>
                            <p className="text-base text-brand-900/80 dark:text-slate-300">
                              Stock: <strong>{formatStockQty(item.available_qty, item.unit)}</strong> • {formatLkr(item.sale_price)}/{item.unit === 'eggs' ? 'egg' : 'L'}
                            </p>
                          </div>
                          {lineTotal > 0 && (
                            <span className="rounded-lg bg-brand-100 px-2.5 py-1 text-base font-bold text-brand-900 dark:bg-brand-950 dark:text-brand-300">
                              {formatLkr(lineTotal)}
                            </span>
                          )}
                        </div>

                        {item.unit === 'eggs' ? (
                          <>
                            <div className="mt-3 grid grid-cols-2 gap-3">
                              <label className="text-base font-semibold">
                                Full trays ({EGGS_PER_TRAY})
                                <input
                                  type="number"
                                  min="0"
                                  step="1"
                                  inputMode="numeric"
                                  aria-label={`${item.name} full trays`}
                                  value={qty > 0 ? Math.floor(qty / EGGS_PER_TRAY) : ''}
                                  onChange={(e) => {
                                    const trays = Math.max(0, Math.trunc(Number(e.target.value) || 0))
                                    const loose = qty % EGGS_PER_TRAY
                                    updateQty(item.id, String(trays * EGGS_PER_TRAY + loose))
                                  }}
                                  className="mt-1 min-h-12 w-full rounded-xl border border-brand-900/25 bg-white px-3 text-center text-lg font-bold dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                                />
                              </label>
                              <label className="text-base font-semibold">
                                Loose eggs
                                <input
                                  type="number"
                                  min="0"
                                  max={EGGS_PER_TRAY - 1}
                                  step="1"
                                  inputMode="numeric"
                                  aria-label={`${item.name} loose eggs`}
                                  value={qty > 0 ? qty % EGGS_PER_TRAY : ''}
                                  onChange={(e) => {
                                    const loose = Math.min(EGGS_PER_TRAY - 1, Math.max(0, Math.trunc(Number(e.target.value) || 0)))
                                    const trays = Math.floor(qty / EGGS_PER_TRAY)
                                    updateQty(item.id, String(trays * EGGS_PER_TRAY + loose))
                                  }}
                                  className="mt-1 min-h-12 w-full rounded-xl border border-brand-900/25 bg-white px-3 text-center text-lg font-bold dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                                />
                              </label>
                            </div>
                            <div className="mt-2 flex items-center justify-between gap-2">
                              <p className="min-w-0 text-base font-semibold">Total: {formatStockQty(qty, item.unit)}</p>
                              <div className="flex shrink-0 gap-2">
                                <button type="button" onClick={() => stepQty(item, -1)} aria-label="Decrease one egg tray" className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-brand-900/20 bg-brand-50 text-brand-950 dark:border-slate-700 dark:bg-slate-800 dark:text-white"><Minus className="h-5 w-5" aria-hidden="true" /></button>
                                <button type="button" onClick={() => stepQty(item, 1)} aria-label="Add one egg tray" className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl bg-emerald-800 text-white"><Plus className="h-5 w-5" aria-hidden="true" /></button>
                              </div>
                            </div>
                          </>
                        ) : (
                          <div className="mt-3 flex items-center gap-2">
                            <button type="button" onClick={() => stepQty(item, -1)} aria-label={`Decrease ${item.name}`} className="inline-flex min-h-12 min-w-14 items-center justify-center rounded-xl border border-brand-900/20 bg-brand-50 text-brand-950 dark:border-slate-700 dark:bg-slate-800 dark:text-white"><Minus className="h-6 w-6" aria-hidden="true" /></button>
                            <input type="number" min="0" step="0.01" inputMode="decimal" aria-label={`${item.name} quantity in litres`} placeholder="0.00 L" value={qtyMap[item.id] ?? ''} onChange={(e) => updateQty(item.id, e.target.value)} className="min-h-12 min-w-0 flex-1 rounded-xl border border-brand-900/25 bg-white px-3 text-center text-xl font-bold dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
                            <button type="button" onClick={() => stepQty(item, 1)} aria-label={`Increase ${item.name}`} className="inline-flex min-h-12 min-w-14 items-center justify-center rounded-xl bg-emerald-800 text-white"><Plus className="h-6 w-6" aria-hidden="true" /></button>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </>
          )}

          {step === 'review' && selectedShop && (
            <div className="space-y-4">
              {saveError && (
                <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-base font-semibold text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
                  {saveError}
                </p>
              )}

              <div className="rounded-2xl border border-brand-900/15 bg-white p-4 space-y-3 dark:border-slate-800 dark:bg-slate-900">
                <div>
                  <p className="text-xs font-semibold uppercase text-brand-700 dark:text-brand-400">Customer</p>
                  <p className="text-lg font-bold">{selectedShop.name}</p>
                </div>

                <div className="divide-y divide-brand-900/10 border-t border-brand-900/10 pt-2 dark:divide-slate-800 dark:border-slate-800">
                  {selectedItems.map((it) => (
                    <div key={it.id} className="flex items-center justify-between py-2">
                      <div>
                        <p className="font-bold">{it.name}</p>
                        <p className="text-sm text-brand-900/75 dark:text-slate-300">
                          {formatQty(it.qty, it.unit)} × {formatLkr(it.sale_price)}
                        </p>
                      </div>
                      <p className="text-base font-bold">{formatLkr(it.lineTotal)}</p>
                    </div>
                  ))}
                </div>

                <div className="space-y-1.5 border-t border-brand-900/15 pt-3 text-base dark:border-slate-800">
                  <div className="flex justify-between font-bold">
                    <span>Delivery Total</span>
                    <span>{formatLkr(deliveryTotal)}</span>
                  </div>
                  <div className="flex justify-between text-brand-900/80 dark:text-slate-300">
                    <span>Previous Balance</span>
                    <span>{formatLkr(prevBalance)}</span>
                  </div>
                  <div className="flex justify-between text-lg font-extrabold text-brand-800 dark:text-brand-400">
                    <span>New Balance</span>
                    <span>{formatLkr(prevBalance + deliveryTotal)}</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 'success' && receipt && (
            <div className="space-y-4">
              <div className="flex flex-col items-center gap-2 rounded-2xl border border-brand-400 bg-white p-6 text-center dark:border-brand-700 dark:bg-slate-900">
                <CheckCircle2 className="h-12 w-12 text-brand-700 dark:text-brand-400" aria-hidden="true" />
                <h3 className="text-xl font-bold">{receipt.delivery_number}</h3>
                <p className="text-base text-brand-900/80 dark:text-slate-300">
                  {receipt.customer_name} • <strong>{formatLkr(receipt.total)}</strong>
                </p>
                <p className="text-sm font-semibold text-brand-800 dark:text-brand-400">
                  New balance: {formatLkr(receipt.new_balance)}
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
                  onClick={() => downloadDeliveryPdf(receipt)}
                  className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-emerald-800 px-5 text-lg font-bold text-white"
                >
                  <Download className="h-5 w-5" aria-hidden="true" />
                  <span>Download PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleShare()}
                  className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl border border-brand-900/20 bg-white px-5 text-lg font-bold text-brand-950 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  <Share2 className="h-5 w-5" aria-hidden="true" />
                  <span>Share</span>
                </button>
                <button
                  type="button"
                  onClick={handleStartAnother}
                  className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-emerald-800 px-5 text-lg font-bold text-white"
                >
                  <Plus className="h-5 w-5" aria-hidden="true" />
                  <span>New delivery</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Sticky footer for Items & Review steps */}
        {step === 'items' && (
          <div className="modal-footer border-t border-brand-900/15 bg-white p-4 sm:rounded-b-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between text-lg font-bold">
              <span>Total</span>
              <span>{formatLkr(deliveryTotal)}</span>
            </div>
            <button
              type="button"
              onClick={goToReview}
              className="min-h-14 w-full rounded-xl bg-emerald-800 px-5 text-lg font-bold text-white"
            >
              Review delivery
            </button>
          </div>
        )}

        {step === 'review' && (
          <div className="modal-footer border-t border-brand-900/15 bg-white p-4 sm:rounded-b-2xl dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleConfirmSave()}
              className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-emerald-800 px-5 text-lg font-bold text-white disabled:opacity-60"
            >
              {saving ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                  <span>Saving delivery...</span>
                </>
              ) : (
                <span>Confirm &amp; save delivery</span>
              )}
            </button>
          </div>
        )}
      </motion.div>
    </motion.div>
  )
}
