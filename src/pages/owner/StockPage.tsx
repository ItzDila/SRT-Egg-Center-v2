import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Edit3,
  PackagePlus,
  ShoppingCart,
  SlidersHorizontal,
} from 'lucide-react'
import { Modal } from '../../components/Modal'
import { useFeedback } from '../../context/FeedbackContext'
import { EmptyState, ErrorState, LoadingState } from '../../components/PageState'
import {
  adjustStock,
  fetchRecentPurchases,
  fetchStockMovements,
  fetchStockSummary,
  fetchSuppliers,
  saveOpeningStock,
  savePurchase,
  updateProductSettings,
  voidPurchase,
} from '../../lib/masterData'
import {
  formatColomboDateTime,
  formatLkr,
  formatQty,
  formatStockQty,
  todayColomboDate,
  type PurchaseItemInput,
  type PurchaseRecord,
  type StockMovement,
  type StockSummaryItem,
  type Supplier,
} from '../../types/masterData'

export function StockPage() {
  const { confirm, notify } = useFeedback()
  const [products, setProducts] = useState<StockSummaryItem[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([])
  const [movements, setMovements] = useState<StockMovement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [tab, setTab] = useState<'purchases' | 'movements'>('purchases')

  // Purchase modal
  const [purchaseOpen, setPurchaseOpen] = useState(false)
  const [purchaseUuid, setPurchaseUuid] = useState('')
  const [supplierId, setSupplierId] = useState('')
  const [purchaseDate, setPurchaseDate] = useState(todayColomboDate())
  const [purchaseNotes, setPurchaseNotes] = useState('')
  const [purchaseLines, setPurchaseLines] = useState<Record<string, { qty: string; cost: string }>>({})
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  // Adjust modal
  const [adjustProduct, setAdjustProduct] = useState<StockSummaryItem | null>(null)
  const [adjustUuid, setAdjustUuid] = useState('')
  const [adjustQty, setAdjustQty] = useState('')
  const [adjustReason, setAdjustReason] = useState('')

  // Opening stock modal
  const [openingProduct, setOpeningProduct] = useState<StockSummaryItem | null>(null)
  const [openingQty, setOpeningQty] = useState('')
  const [openingCost, setOpeningCost] = useState('')

  // Edit product settings modal
  const [editProduct, setEditProduct] = useState<StockSummaryItem | null>(null)
  const [editPrice, setEditPrice] = useState('')
  const [editLowLevel, setEditLowLevel] = useState('')

  // Void purchase modal
  const [voidTarget, setVoidTarget] = useState<PurchaseRecord | null>(null)
  const [voidReason, setVoidReason] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [prodList, supList, purList, movList] = await Promise.all([
        fetchStockSummary(),
        fetchSuppliers(),
        fetchRecentPurchases(),
        fetchStockMovements(),
      ])
      setProducts(prodList)
      setSuppliers(supList.filter((s) => s.active))
      setPurchases(purList)
      setMovements(movList)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load stock.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  function openPurchaseModal() {
    setPurchaseUuid(crypto.randomUUID())
    setSupplierId(suppliers[0]?.id ?? '')
    setPurchaseDate(todayColomboDate())
    setPurchaseNotes('')
    const lines: Record<string, { qty: string; cost: string }> = {}
    products.forEach((p) => {
      lines[p.id] = { qty: '', cost: '' }
    })
    setPurchaseLines(lines)
    setFormError(null)
    setPurchaseOpen(true)
  }

  async function handleSavePurchase(e: FormEvent) {
    e.preventDefault()
    setFormError(null)
    if (!supplierId) {
      setFormError('Select a supplier first (add one under Suppliers if empty).')
      return
    }
    const items: PurchaseItemInput[] = []
    for (const p of products) {
      const line = purchaseLines[p.id]
      if (!line) continue
      const qtyRaw = line.qty.trim()
      const costRaw = line.cost.trim()
      if (!qtyRaw && !costRaw) continue
      const qty = Number(qtyRaw)
      const cost = Number(costRaw)
      if (!qty || qty <= 0 || !cost || cost <= 0) {
        setFormError(`Enter both quantity and unit cost above zero for ${p.name}.`)
        return
      }
      if (p.unit === 'eggs' && !Number.isInteger(qty)) {
        setFormError('Eggs must be a whole number.')
        return
      }
      items.push({ product_id: p.id, qty, unit_cost: cost })
    }
    if (items.length === 0) {
      setFormError('Enter at least one product quantity and cost.')
      return
    }
    const ok = await confirm({
      title: 'Save purchase?',
      message: 'This will add the items to stock and update weighted average cost.',
      confirmLabel: 'Save purchase',
    })
    if (!ok) return
    setSaving(true)
    try {
      await savePurchase({
        id: purchaseUuid,
        supplierId,
        purchaseDate,
        notes: purchaseNotes,
        items,
      })
      setPurchaseOpen(false)
      notify('success', 'Purchase saved and stock updated.')
      await load()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save purchase.'
      setFormError(msg)
      notify('error', msg)
    } finally {
      setSaving(false)
    }
  }

  function openAdjustModal(p: StockSummaryItem) {
    setAdjustProduct(p)
    setAdjustUuid(crypto.randomUUID())
    setAdjustQty('')
    setAdjustReason('')
    setFormError(null)
  }

  async function handleSaveAdjust(e: FormEvent) {
    e.preventDefault()
    if (!adjustProduct) return
    setFormError(null)
    const delta = Number(adjustQty)
    if (!delta || Number.isNaN(delta)) {
      setFormError('Enter a non-zero quantity (use minus for broken/spoiled).')
      return
    }
    if (!adjustReason.trim()) {
      setFormError('Enter a reason (e.g. Broken, Spoiled, Counted difference).')
      return
    }
    const ok = await confirm({
      title: `Adjust ${adjustProduct.name}?`,
      message: `Change stock by ${delta} ${adjustProduct.unit} (${adjustReason.trim()})?`,
      confirmLabel: 'Save adjustment',
    })
    if (!ok) return
    setSaving(true)
    try {
      await adjustStock({
        id: adjustUuid,
        productId: adjustProduct.id,
        qtyDelta: delta,
        reason: adjustReason,
      })
      setAdjustProduct(null)
      notify('success', 'Stock adjusted.')
      await load()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not adjust stock.'
      setFormError(msg)
      notify('error', msg)
    } finally {
      setSaving(false)
    }
  }

  async function handleSaveOpening(e: FormEvent) {
    e.preventDefault()
    if (!openingProduct) return
    setFormError(null)
    const qty = Number(openingQty)
    const cost = Number(openingCost)
    if (!qty || qty <= 0 || !cost || cost <= 0) {
      setFormError('Enter opening quantity and unit cost above zero.')
      return
    }
    const ok = await confirm({
      title: `Set opening stock for ${openingProduct.name}?`,
      message: 'Opening stock can only be entered once when starting with existing inventory.',
      confirmLabel: 'Save opening stock',
    })
    if (!ok) return
    setSaving(true)
    try {
      await saveOpeningStock(openingProduct.id, qty, cost)
      setOpeningProduct(null)
      notify('success', 'Opening stock saved.')
      await load()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save opening stock.'
      setFormError(msg)
      notify('error', msg)
    } finally {
      setSaving(false)
    }
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault()
    if (!editProduct) return
    setFormError(null)
    const price = Number(editPrice)
    const low = Number(editLowLevel)
    if (Number.isNaN(price) || price < 0 || Number.isNaN(low) || low < 0) {
      setFormError('Enter valid numbers for price and low-stock level.')
      return
    }
    const ok = await confirm({
      title: `Update ${editProduct.name}?`,
      message: 'Save new default selling price and low-stock warning level?',
      confirmLabel: 'Save settings',
    })
    if (!ok) return
    setSaving(true)
    try {
      await updateProductSettings(editProduct.id, price, low)
      setEditProduct(null)
      notify('success', 'Product settings saved.')
      await load()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not update product.'
      setFormError(msg)
      notify('error', msg)
    } finally {
      setSaving(false)
    }
  }

  async function handleVoidPurchase(e: FormEvent) {
    e.preventDefault()
    if (!voidTarget) return
    setFormError(null)
    if (!voidReason.trim()) {
      setFormError('Enter a reason to void this purchase.')
      return
    }
    const ok = await confirm({
      title: 'Void purchase?',
      message: 'Stock will be reduced and weighted average cost will be recalculated.',
      confirmLabel: 'Void purchase',
      tone: 'danger',
    })
    if (!ok) return
    setSaving(true)
    try {
      await voidPurchase(voidTarget.id, voidReason)
      setVoidTarget(null)
      notify('success', 'Purchase voided and average cost recalculated.')
      await load()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not void purchase.'
      setFormError(msg)
      notify('error', msg)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-4 border-brand-400 pb-3">
        <div>
          <h1 className="text-2xl font-bold text-brand-950 dark:text-white">Stock</h1>
          <p className="text-sm text-brand-900/80 dark:text-slate-300">
            Live quantities, average cost, purchases, and adjustments
          </p>
        </div>
        <button
          type="button"
          onClick={openPurchaseModal}
          className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-emerald-800 px-4 py-3 text-base font-bold text-white shadow-xs"
        >
          <ShoppingCart className="h-5 w-5" aria-hidden="true" />
          <span>Add purchase</span>
        </button>
      </div>

      {notice && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-brand-400 bg-brand-100 p-3 text-base font-semibold text-brand-950 dark:border-brand-700 dark:bg-brand-950 dark:text-brand-100">
          <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {loading ? (
        <LoadingState message="Loading stock..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : products.length === 0 ? (
        <EmptyState title="No products found" description="Seed products in Supabase to manage stock." />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {products.map((p) => {
              const isLow = p.current_qty <= p.low_stock_level
              return (
                <article
                  key={p.id}
                  className={`flex flex-col justify-between rounded-2xl border bg-white p-4 shadow-xs dark:bg-slate-900 ${
                    isLow
                      ? 'border-amber-500 ring-1 ring-amber-400/50'
                      : 'border-brand-900/15 dark:border-slate-800'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="text-lg font-bold text-brand-950 dark:text-white">{p.name}</h2>
                      {isLow && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2 py-1 text-xs font-bold text-amber-900 dark:bg-amber-950 dark:text-amber-300">
                          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                          Low
                        </span>
                      )}
                    </div>
                    <p className="mt-2 text-2xl font-extrabold text-brand-800 dark:text-brand-400">
                      {formatStockQty(p.current_qty, p.unit)}
                    </p>
                    <div className="mt-2 space-y-0.5 text-sm text-brand-900/80 dark:text-slate-300">
                      <p>Sale price: <strong>{formatLkr(p.sale_price)}</strong></p>
                      <p>Avg cost: <strong>{formatLkr(p.average_cost)}</strong></p>
                      <p>Low alert at: {formatStockQty(p.low_stock_level, p.unit)}</p>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => openAdjustModal(p)}
                      className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-brand-900/20 bg-brand-50 px-2 text-base font-semibold text-brand-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                      <span>Adjust</span>
                    </button>
                    <button
                      type="button"
                      onClick={openPurchaseModal}
                      className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-brand-900/20 bg-brand-50 px-2 text-base font-semibold text-brand-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                      <span>Add purchase</span>
                    </button>
                    <button
                      type="button"
                      disabled={p.has_movements}
                      onClick={() => {
                        setOpeningProduct(p)
                        setOpeningQty('')
                        setOpeningCost('')
                        setFormError(null)
                      }}
                      className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl bg-emerald-800 px-2 text-base font-bold text-white disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-700 dark:disabled:bg-slate-700 dark:disabled:text-slate-300"
                    >
                      <PackagePlus className="h-4 w-4" aria-hidden="true" />
                      <span>{p.has_movements ? 'Opening set' : 'Opening stock'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditProduct(p)
                        setEditPrice(String(p.sale_price))
                        setEditLowLevel(String(p.low_stock_level))
                        setFormError(null)
                      }}
                      className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-brand-900/20 bg-white px-2 text-base font-semibold text-brand-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <Edit3 className="h-4 w-4" aria-hidden="true" />
                      <span>Price</span>
                    </button>
                  </div>

                  <div className="mt-4 border-t border-brand-900/10 pt-3 dark:border-slate-800">
                    <h3 className="text-base font-bold">Recent movement history</h3>
                    {movements.filter((movement) => movement.product_id === p.id).slice(0, 3).length === 0 ? (
                      <p className="mt-1 text-base text-brand-900/75 dark:text-slate-300">No stock movements yet.</p>
                    ) : (
                      <ul className="mt-1 space-y-1">
                        {movements.filter((movement) => movement.product_id === p.id).slice(0, 3).map((movement) => (
                          <li key={movement.id} className="flex flex-wrap justify-between gap-x-3 text-base text-brand-900/80 dark:text-slate-300">
                            <span>{movement.movement_type}: {movement.qty > 0 ? '+' : ''}{formatQty(movement.qty, p.unit)}</span>
                            <time dateTime={movement.created_at}>{formatColomboDateTime(movement.created_at)}</time>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </article>
              )
            })}
          </div>

          <div className="space-y-3 pt-2">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setTab('purchases')}
                className={`min-h-12 flex-1 rounded-xl px-4 text-base font-bold ${
                  tab === 'purchases'
                    ? 'bg-brand-800 text-white'
                    : 'border border-brand-900/20 bg-white text-brand-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
                }`}
              >
                Recent purchases ({purchases.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('movements')}
                className={`min-h-12 flex-1 rounded-xl px-4 text-base font-bold ${
                  tab === 'movements'
                    ? 'bg-brand-800 text-white'
                    : 'border border-brand-900/20 bg-white text-brand-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
                }`}
              >
                Movement history ({movements.length})
              </button>
            </div>

            {tab === 'purchases' && (
              <div className="space-y-2">
                {purchases.length === 0 ? (
                  <EmptyState title="No purchases yet" description="Tap Add purchase to record stock bought from a supplier." />
                ) : (
                  purchases.map((pur) => (
                    <div
                      key={pur.id}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-white p-4 dark:bg-slate-900 ${
                        pur.voided
                          ? 'border-red-300 opacity-70 dark:border-red-900/50'
                          : 'border-brand-900/15 dark:border-slate-800'
                      }`}
                    >
                      <div className={pur.voided ? 'line-through' : ''}>
                        <p className="font-bold text-brand-950 dark:text-white">
                          {pur.supplier?.name ?? 'Supplier'} • {pur.purchase_date}
                        </p>
                        <p className="text-sm text-brand-900/80 dark:text-slate-300">
                          {(pur.purchase_items ?? [])
                            .map(
                              (item) =>
                                `${formatQty(item.qty, item.product?.unit ?? 'L')} ${item.product?.name ?? ''} @ ${formatLkr(item.unit_cost)}`
                            )
                            .join(', ')}
                        </p>
                        {pur.voided && pur.void_reason && (
                          <p className="text-xs font-semibold text-red-700 no-underline dark:text-red-400">
                            Voided: {pur.void_reason}
                          </p>
                        )}
                      </div>
                      {!pur.voided && (
                        <button
                          type="button"
                          onClick={() => {
                            setVoidTarget(pur)
                            setVoidReason('')
                            setFormError(null)
                          }}
                          className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-red-300 bg-red-50 px-3 text-sm font-semibold text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200"
                        >
                          <Ban className="h-4 w-4" aria-hidden="true" />
                          <span>Void</span>
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {tab === 'movements' && (
              <div className="space-y-2">
                {movements.length === 0 ? (
                  <EmptyState title="No stock movements yet" description="Opening stock, purchases, and adjustments appear here." />
                ) : (
                  movements.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-brand-900/15 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div>
                        <p className="font-bold text-brand-950 dark:text-white">
                          {m.product?.name ?? 'Product'} •{' '}
                          <span className="capitalize">{m.movement_type}</span>
                        </p>
                        <p className="text-sm text-brand-900/80 dark:text-slate-300">
                          {m.reason || 'Movement'} • {formatColomboDateTime(m.created_at)}
                        </p>
                      </div>
                      <span
                        className={`text-base font-extrabold ${
                          m.qty >= 0
                            ? 'text-brand-700 dark:text-brand-400'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {m.qty > 0 ? '+' : ''}
                        {formatQty(m.qty, m.product?.unit ?? 'L')}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </>
      )}

      {purchaseOpen && (
        <Modal title="Add purchase" onClose={() => setPurchaseOpen(false)}>
          <form onSubmit={(e) => void handleSavePurchase(e)} className="space-y-4">
            {formError && (
              <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800 dark:bg-red-950 dark:text-red-200">
                {formError}
              </p>
            )}
            <div>
              <label className="mb-1 block text-sm font-semibold">Supplier</label>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-brand-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                {suppliers.length === 0 && <option value="">No active suppliers</option>}
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold">Purchase date</label>
              <input
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-brand-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            {products.map((p) => (
              <div key={p.id} className="rounded-xl border border-brand-900/15 p-3 dark:border-slate-700">
                <p className="mb-2 font-bold">
                  {p.name} ({p.unit})
                </p>
                <div className={p.unit === 'eggs' ? 'space-y-2' : 'grid grid-cols-2 gap-2'}>
                  {p.unit === 'eggs' ? (
                    <EggQuantityFields
                      label={`${p.name} purchase quantity`}
                      value={purchaseLines[p.id]?.qty ?? ''}
                      onChange={(qty) => setPurchaseLines({ ...purchaseLines, [p.id]: { ...purchaseLines[p.id], qty } })}
                    />
                  ) : (
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      aria-label={`${p.name} quantity in litres`}
                      placeholder="Qty (L)"
                      value={purchaseLines[p.id]?.qty ?? ''}
                      onChange={(e) => setPurchaseLines({ ...purchaseLines, [p.id]: { ...purchaseLines[p.id], qty: e.target.value } })}
                      className="min-h-12 w-full rounded-xl border border-brand-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  )}
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    placeholder="Unit cost (LKR)"
                    value={purchaseLines[p.id]?.cost ?? ''}
                    onChange={(e) =>
                      setPurchaseLines({
                        ...purchaseLines,
                        [p.id]: { ...purchaseLines[p.id], cost: e.target.value },
                      })
                    }
                    className="min-h-12 w-full rounded-xl border border-brand-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
              </div>
            ))}
            <div>
              <label className="mb-1 block text-sm font-semibold">Notes (optional)</label>
              <input
                type="text"
                value={purchaseNotes}
                onChange={(e) => setPurchaseNotes(e.target.value)}
                placeholder="Bill number or note"
                className="min-h-12 w-full rounded-xl border border-brand-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="min-h-14 w-full rounded-xl bg-emerald-800 px-5 text-lg font-bold text-white disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save purchase'}
            </button>
          </form>
        </Modal>
      )}

      {adjustProduct && (
        <Modal title={`Adjust stock: ${adjustProduct.name}`} onClose={() => setAdjustProduct(null)}>
          <form onSubmit={(e) => void handleSaveAdjust(e)} className="space-y-4">
            {formError && (
              <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800 dark:bg-red-950 dark:text-red-200">
                {formError}
              </p>
            )}
            <p className="text-sm text-brand-900/80 dark:text-slate-300">
              Current stock: <strong>{formatStockQty(adjustProduct.current_qty, adjustProduct.unit)}</strong>. Use a minus sign (e.g. -5 eggs) for broken or spoiled items.
            </p>
            <div>
              <label className="mb-1 block text-sm font-semibold">Quantity change ({adjustProduct.unit})</label>
              <input
                type="number"
                step={adjustProduct.unit === 'eggs' ? '1' : '0.01'}
                inputMode={adjustProduct.unit === 'eggs' ? 'numeric' : 'decimal'}
                value={adjustQty}
                onChange={(e) => setAdjustQty(e.target.value)}
                placeholder="e.g. -10 or 5"
                className="min-h-12 w-full rounded-xl border border-brand-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold">Reason (required)</label>
              <input
                type="text"
                required
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="Broken, spoiled, or counted difference"
                className="min-h-12 w-full rounded-xl border border-brand-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="min-h-14 w-full rounded-xl bg-emerald-800 px-5 text-lg font-bold text-white disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save adjustment'}
            </button>
          </form>
        </Modal>
      )}

      {openingProduct && (
        <Modal title={`Opening stock: ${openingProduct.name}`} onClose={() => setOpeningProduct(null)}>
          <form onSubmit={(e) => void handleSaveOpening(e)} className="space-y-4">
            {formError && (
              <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800 dark:bg-red-950 dark:text-red-200">
                {formError}
              </p>
            )}
            <p className="text-sm text-brand-900/80 dark:text-slate-300">
              Entered once when starting with existing stock.
            </p>
            <div>
              <label className="mb-1 block text-sm font-semibold">Opening quantity ({openingProduct.unit})</label>
              {openingProduct.unit === 'eggs' ? (
                <EggQuantityFields label="Opening egg quantity" value={openingQty} onChange={setOpeningQty} />
              ) : (
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  aria-label="Opening stock quantity in litres"
                  value={openingQty}
                  onChange={(e) => setOpeningQty(e.target.value)}
                  className="min-h-12 w-full rounded-xl border border-brand-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              )}
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold">Unit cost (LKR)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={openingCost}
                onChange={(e) => setOpeningCost(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-brand-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="min-h-14 w-full rounded-xl bg-emerald-800 px-5 text-lg font-bold text-white disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save opening stock'}
            </button>
          </form>
        </Modal>
      )}

      {editProduct && (
        <Modal title={`Edit ${editProduct.name}`} onClose={() => setEditProduct(null)}>
          <form onSubmit={(e) => void handleSaveSettings(e)} className="space-y-4">
            {formError && (
              <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800 dark:bg-red-950 dark:text-red-200">
                {formError}
              </p>
            )}
            <div>
              <label className="mb-1 block text-sm font-semibold">Default sale price (LKR)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={editPrice}
                onChange={(e) => setEditPrice(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-brand-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold">Low stock warning at ({editProduct.unit})</label>
              <input
                type="number"
                min="0"
                step={editProduct.unit === 'eggs' ? '1' : '0.01'}
                inputMode={editProduct.unit === 'eggs' ? 'numeric' : 'decimal'}
                value={editLowLevel}
                onChange={(e) => setEditLowLevel(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-brand-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="min-h-14 w-full rounded-xl bg-emerald-800 px-5 text-lg font-bold text-white disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save settings'}
            </button>
          </form>
        </Modal>
      )}

      {voidTarget && (
        <Modal title="Void purchase" onClose={() => setVoidTarget(null)}>
          <form onSubmit={(e) => void handleVoidPurchase(e)} className="space-y-4">
            {formError && (
              <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800 dark:bg-red-950 dark:text-red-200">
                {formError}
              </p>
            )}
            <p className="text-sm text-brand-900/80 dark:text-slate-300">
              Voiding removes this purchase from stock and recalculates average cost. Blocked if stock would drop below zero.
            </p>
            <div>
              <label className="mb-1 block text-sm font-semibold">Reason (required)</label>
              <input
                type="text"
                required
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="Wrong bill or cancelled order"
                className="min-h-12 w-full rounded-xl border border-brand-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="min-h-14 w-full rounded-xl bg-red-700 px-5 text-lg font-bold text-white disabled:opacity-60"
            >
              {saving ? 'Voiding...' : 'Confirm void purchase'}
            </button>
          </form>
        </Modal>
      )}
    </section>
  )
}

function EggQuantityFields({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  const total = Math.max(0, Math.trunc(Number(value) || 0))
  const trays = Math.floor(total / 30)
  const loose = total % 30

  return (
    <fieldset className="space-y-2">
      <legend className="text-base font-semibold">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-base font-medium">
          Full trays (30)
          <input type="number" min="0" step="1" inputMode="numeric" aria-label={`${label} full trays`} value={total ? trays : ''} onChange={(e) => onChange(String(Math.max(0, Math.trunc(Number(e.target.value) || 0)) * 30 + loose))} className="mt-1 min-h-12 w-full rounded-xl border border-brand-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
        </label>
        <label className="text-base font-medium">
          Loose eggs
          <input type="number" min="0" max="29" step="1" inputMode="numeric" aria-label={`${label} loose eggs`} value={total ? loose : ''} onChange={(e) => onChange(String(trays * 30 + Math.min(29, Math.max(0, Math.trunc(Number(e.target.value) || 0)))))} className="mt-1 min-h-12 w-full rounded-xl border border-brand-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
        </label>
      </div>
      <p className="text-base text-brand-900/75 dark:text-slate-300">Total: {total} eggs</p>
    </fieldset>
  )
}
