import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Download } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { EmptyState, ErrorState, LoadingState } from '../../components/PageState'
import { fetchCustomerStatement } from '../../lib/collections'
import { downloadCustomerStatementPdf } from '../../lib/collectionPdf'
import { fetchCustomerBalance } from '../../lib/deliveries'
import { fetchCustomers } from '../../lib/masterData'
import type { StatementEntry } from '../../types/collections'
import { formatColomboDateTime, formatLkr, type Customer } from '../../types/masterData'

export function CustomerStatementPage() {
  const { customerId } = useParams<{ customerId: string }>()
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [entries, setEntries] = useState<StatementEntry[]>([])
  const [balance, setBalance] = useState<number>(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!customerId) return
    setLoading(true)
    setError(null)
    try {
      const [custList, stmt, bal] = await Promise.all([
        fetchCustomers(),
        fetchCustomerStatement(customerId),
        fetchCustomerBalance(customerId),
      ])
      const found = custList.find((c) => c.id === customerId) ?? null
      setCustomer(found)
      setEntries(stmt)
      setBalance(bal)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load statement.')
    } finally {
      setLoading(false)
    }
  }, [customerId])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-4 border-amber-400 pb-3">
        <div className="flex items-center gap-3">
          <Link
            to="/owner/customers"
            aria-label="Back to customers"
            className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-emerald-900/20 bg-white text-emerald-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </Link>
          <div>
            <h1 className="text-2xl font-bold text-emerald-950 dark:text-white">
              {customer?.name ?? 'Customer Statement'}
            </h1>
            {customer && (
              <p className="text-sm text-emerald-900/80 dark:text-slate-300">
                Current balance: <strong className="text-emerald-800 dark:text-emerald-400">{formatLkr(balance)}</strong>
              </p>
            )}
          </div>
        </div>
        {customer && (
          <button
            type="button"
            onClick={() => downloadCustomerStatementPdf(customer, entries, balance)}
            className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-emerald-800 px-4 py-3 text-base font-bold text-white shadow-xs"
          >
            <Download className="h-5 w-5" aria-hidden="true" />
            <span>Export PDF</span>
          </button>
        )}
      </div>

      {loading ? (
        <LoadingState message="Loading statement..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : !customer ? (
        <EmptyState title="Customer not found" description="Return to Customers and select a shop." />
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-2xl border border-emerald-900/15 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <span className="font-semibold">Opening balance</span>
            <span className="font-bold">{formatLkr(customer.opening_balance)}</span>
          </div>

          {entries.length === 0 ? (
            <EmptyState
              title="No deliveries or payments yet"
              description="Deliveries and payments for this customer will appear here."
            />
          ) : (
            <div className="space-y-2">
              {entries.map((e) => (
                <div
                  key={`${e.entry_type}-${e.entry_id}`}
                  className={`flex items-center justify-between gap-3 rounded-2xl border bg-white p-4 dark:bg-slate-900 ${
                    e.status === 'voided'
                      ? 'border-red-300 opacity-70 dark:border-red-900/50'
                      : 'border-emerald-900/15 dark:border-slate-800'
                  }`}
                >
                  <div className={e.status === 'voided' ? 'line-through' : ''}>
                    <p className="text-xs font-bold uppercase text-emerald-700 dark:text-emerald-400">
                      {e.ref_number}
                    </p>
                    <p className="font-bold text-emerald-950 dark:text-white">{e.description}</p>
                    <p className="text-sm text-emerald-900/75 dark:text-slate-300">
                      {formatColomboDateTime(e.entry_at)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p
                      className={`text-base font-extrabold ${
                        e.debit > 0
                          ? 'text-emerald-950 dark:text-white'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {e.debit > 0 ? `+${formatLkr(e.debit)}` : `-${formatLkr(e.credit)}`}
                    </p>
                    <p className="text-xs font-semibold text-emerald-900/75 dark:text-slate-400">
                      Bal: {formatLkr(e.running_balance)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
