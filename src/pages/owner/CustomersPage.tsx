import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { CheckCircle2, Edit3, FileText, Plus, Power, Search, Tag } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Modal } from '../../components/Modal'
import { useFeedback } from '../../context/FeedbackContext'
import { EmptyState, ErrorState, LoadingState } from '../../components/PageState'
import {
  fetchCustomerPrices,
  fetchCustomers,
  fetchStockSummary,
  saveCustomer,
  setCustomerActive,
  upsertCustomerPrice,
} from '../../lib/masterData'
import { formatLkr, type Customer, type CustomerType, type StockSummaryItem } from '../../types/masterData'

export function CustomersPage() {
  const { confirm, notify } = useFeedback()
  const [customers, setCustomers] = useState<Customer[]>([])
  const [products, setProducts] = useState<StockSummaryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [showInactive, setShowInactive] = useState(false)

  // Add/Edit modal
  const [editing, setEditing] = useState<Customer | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [name, setName] = useState('')
  const [type, setType] = useState<CustomerType>('shop')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')
  const [openingBalance, setOpeningBalance] = useState('0')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  // Custom prices modal
  const [priceCustomer, setPriceCustomer] = useState<Customer | null>(null)
  const [priceInputs, setPriceInputs] = useState<Record<string, string>>({})
  const [savingPrices, setSavingPrices] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [custList, prodList] = await Promise.all([fetchCustomers(), fetchStockSummary()])
      setCustomers(custList)
      setProducts(prodList)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load customers.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return customers.filter((c) => {
      if (!showInactive && !c.active) return false
      if (!q) return true
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.address.toLowerCase().includes(q)
      )
    })
  }, [customers, search, showInactive])

  function openNew() {
    setEditing(null)
    setName('')
    setType('shop')
    setPhone('')
    setAddress('')
    setOpeningBalance('0')
    setFormError(null)
    setModalOpen(true)
  }

  function openEdit(c: Customer) {
    setEditing(c)
    setName(c.name)
    setType(c.type)
    setPhone(c.phone)
    setAddress(c.address)
    setOpeningBalance(String(c.opening_balance))
    setFormError(null)
    setModalOpen(true)
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    setFormError(null)
    if (!name.trim()) {
      setFormError('Enter the customer name.')
      return
    }
    const bal = Number(openingBalance || 0)
    if (Number.isNaN(bal)) {
      setFormError('Enter a valid opening balance.')
      return
    }
    const ok = await confirm({
      title: editing ? 'Save customer changes?' : 'Add new customer?',
      message: editing ? `Save changes for ${name.trim()}?` : `Add ${name.trim()} to your customer list?`,
      confirmLabel: 'Save',
    })
    if (!ok) return
    setSaving(true)
    try {
      await saveCustomer({
        id: editing?.id,
        name,
        type,
        phone,
        address,
        opening_balance: bal,
      })
      setModalOpen(false)
      notify('success', editing ? 'Customer updated.' : 'Customer added.')
      await load()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save customer.'
      setFormError(msg)
      notify('error', msg)
    } finally {
      setSaving(false)
    }
  }

  async function handleToggleActive(c: Customer) {
    const next = !c.active
    const verb = next ? 'Activate' : 'Deactivate'
    const ok = await confirm({
      title: `${verb} ${c.name}?`,
      message: next ? 'This customer will appear in delivery lists again.' : 'Inactive customers are hidden from new deliveries.',
      confirmLabel: verb,
      tone: next ? 'primary' : 'danger',
    })
    if (!ok) return
    try {
      await setCustomerActive(c.id, next)
      notify('success', `${c.name} ${next ? 'activated' : 'deactivated'}.`)
      await load()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not update customer.'
      setError(msg)
      notify('error', msg)
    }
  }

  async function openPrices(c: Customer) {
    setPriceCustomer(c)
    setPriceInputs({})
    try {
      const existing = await fetchCustomerPrices(c.id)
      const map: Record<string, string> = {}
      existing.forEach((p) => {
        map[p.product_id] = String(p.price)
      })
      setPriceInputs(map)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load custom prices.')
    }
  }

  async function handleSavePrices(e: FormEvent) {
    e.preventDefault()
    if (!priceCustomer) return
    const ok = await confirm({
      title: 'Save custom prices?',
      message: `Save custom product prices for ${priceCustomer.name}?`,
      confirmLabel: 'Save prices',
    })
    if (!ok) return
    setSavingPrices(true)
    try {
      for (const prod of products) {
        const raw = (priceInputs[prod.id] ?? '').trim()
        const val = raw === '' ? null : Number(raw)
        if (val !== null && (Number.isNaN(val) || val < 0)) {
          throw new Error(`Invalid price for ${prod.name}`)
        }
        await upsertCustomerPrice(priceCustomer.id, prod.id, val)
      }
      setPriceCustomer(null)
      notify('success', 'Custom prices saved.')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save custom prices.'
      setError(msg)
      notify('error', msg)
    } finally {
      setSavingPrices(false)
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-4 border-amber-400 pb-3">
        <div>
          <h1 className="text-2xl font-bold text-emerald-950 dark:text-white">Customers</h1>
          <p className="text-sm text-emerald-900/80 dark:text-slate-300">Shops and restaurants</p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-emerald-800 px-4 py-3 text-base font-bold text-white shadow-xs"
        >
          <Plus className="h-5 w-5" aria-hidden="true" />
          <span>Add customer</span>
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
            aria-label="Search customers"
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
        <LoadingState message="Loading customers..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No customers found"
          description="Add your first shop or restaurant, or clear the search filter."
          actionLabel="Add customer"
          onAction={openNew}
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {filtered.map((c) => (
            <article
              key={c.id}
              className={`rounded-2xl border bg-white p-4 shadow-xs dark:bg-slate-900 ${
                c.active
                  ? 'border-emerald-900/15 dark:border-slate-800'
                  : 'border-red-300 opacity-75 dark:border-red-900/50'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-emerald-950 dark:text-white">{c.name}</h2>
                  <p className="text-sm font-semibold capitalize text-emerald-700 dark:text-emerald-400">
                    {c.type} {!c.active && '• Inactive'}
                  </p>
                </div>
                <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-sm font-bold text-emerald-900 dark:bg-slate-800 dark:text-emerald-300">
                  Opening: {formatLkr(c.opening_balance)}
                </span>
              </div>

              {(c.phone || c.address) && (
                <p className="mt-2 text-sm text-emerald-900/80 dark:text-slate-300">
                  {[c.phone, c.address].filter(Boolean).join(' • ')}
                </p>
              )}

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => openEdit(c)}
                  className="inline-flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-900/20 bg-emerald-50 px-3 text-sm font-semibold text-emerald-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <Edit3 className="h-4 w-4" aria-hidden="true" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  onClick={() => void openPrices(c)}
                  className="inline-flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-900/20 bg-emerald-50 px-3 text-sm font-semibold text-emerald-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <Tag className="h-4 w-4" aria-hidden="true" />
                  <span>Prices</span>
                </button>
                <Link
                  to={`/owner/customers/${c.id}`}
                  className="inline-flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-900/20 bg-white px-3 text-sm font-semibold text-emerald-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  <span>Statement</span>
                </Link>
                <button
                  type="button"
                  onClick={() => void handleToggleActive(c)}
                  className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-emerald-900/20 bg-white px-3 text-sm font-semibold text-emerald-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <Power className="h-4 w-4" aria-hidden="true" />
                  <span>{c.active ? 'Deactivate' : 'Activate'}</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {modalOpen && (
        <Modal title={editing ? 'Edit customer' : 'Add customer'} onClose={() => setModalOpen(false)}>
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
              <label className="mb-1 block text-sm font-semibold">Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as CustomerType)}
                className="min-h-12 w-full rounded-xl border border-emerald-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="shop">Shop</option>
                <option value="restaurant">Restaurant</option>
              </select>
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
            <div>
              <label className="mb-1 block text-sm font-semibold">Opening balance (LKR)</label>
              <input
                type="number"
                step="0.01"
                inputMode="decimal"
                value={openingBalance}
                onChange={(e) => setOpeningBalance(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-emerald-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="min-h-14 w-full rounded-xl bg-emerald-800 px-5 text-lg font-bold text-white disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save customer'}
            </button>
          </form>
        </Modal>
      )}

      {priceCustomer && (
        <Modal title={`Custom prices: ${priceCustomer.name}`} onClose={() => setPriceCustomer(null)}>
          <form onSubmit={(e) => void handleSavePrices(e)} className="space-y-4">
            <p className="text-sm text-emerald-900/80 dark:text-slate-300">
              Leave blank to use the default selling price.
            </p>
            {products.map((prod) => (
              <div key={prod.id}>
                <label className="mb-1 block text-sm font-semibold">
                  {prod.name} (default: {formatLkr(prod.sale_price)})
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  placeholder={String(prod.sale_price)}
                  value={priceInputs[prod.id] ?? ''}
                  onChange={(e) => setPriceInputs({ ...priceInputs, [prod.id]: e.target.value })}
                  className="min-h-12 w-full rounded-xl border border-emerald-900/25 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            ))}
            <button
              type="submit"
              disabled={savingPrices}
              className="min-h-14 w-full rounded-xl bg-emerald-800 px-5 text-lg font-bold text-white disabled:opacity-60"
            >
              {savingPrices ? 'Saving...' : 'Save custom prices'}
            </button>
          </form>
        </Modal>
      )}
    </section>
  )
}
