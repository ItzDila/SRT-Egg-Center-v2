import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, TrendingUp } from 'lucide-react'
import { EmptyState, ErrorState, LoadingState } from '../../components/PageState'
import { colomboDateOffset, colomboMonthStart, fetchOwnerStats } from '../../lib/stats'
import { formatColomboDateTime, formatLkr, formatQty, todayColomboDate } from '../../types/masterData'
import type { OwnerStats } from '../../types/stats'

type Preset = 'today' | 'week' | 'month' | 'custom'

export function StatsPage() {
  const today = todayColomboDate()
  const [preset, setPreset] = useState<Preset>('today')
  const [startDate, setStartDate] = useState(today)
  const [endDate, setEndDate] = useState(today)
  const [stats, setStats] = useState<OwnerStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  function selectPreset(next: Preset) {
    setPreset(next)
    if (next === 'today') {
      setStartDate(today)
      setEndDate(today)
    } else if (next === 'week') {
      setStartDate(colomboDateOffset(6))
      setEndDate(today)
    } else if (next === 'month') {
      setStartDate(colomboMonthStart())
      setEndDate(today)
    }
  }

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setStats(await fetchOwnerStats(startDate, endDate))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load stats.')
    } finally {
      setLoading(false)
    }
  }, [startDate, endDate])

  useEffect(() => {
    void load()
  }, [load])

  const maxTrend = Math.max(
    1,
    ...(stats?.daily_trend.map((d) => Math.max(d.sales, d.collected)) ?? [1])
  )

  return (
    <section className="space-y-5">
      <div className="border-b-4 border-amber-400 pb-3">
        <h1 className="text-2xl font-bold text-emerald-950 dark:text-white">Stats</h1>
        <p className="text-sm text-emerald-900/80 dark:text-slate-300">
          Sales, cost, gross profit, and balances (Asia/Colombo)
        </p>
      </div>

      {/* Date filter */}
      <div className="space-y-2">
        <div className="grid grid-cols-4 gap-2">
          {(['today', 'week', 'month', 'custom'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => selectPreset(p)}
              className={`min-h-12 rounded-xl text-sm font-bold capitalize ${
                preset === p
                  ? 'bg-emerald-800 text-white'
                  : 'border border-emerald-900/20 bg-white text-emerald-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
              }`}
            >
              {p}
            </button>
          ))}
        </div>

        {preset === 'custom' && (
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              aria-label="Start date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="min-h-12 rounded-xl border border-emerald-900/20 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            <input
              type="date"
              aria-label="End date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="min-h-12 rounded-xl border border-emerald-900/20 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>
        )}
      </div>

      {loading ? (
        <LoadingState message="Calculating stats..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : !stats ? (
        <EmptyState title="No stats available" description="Start recording deliveries to see stats." />
      ) : (
        <>
          {/* Summary cards */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MetricCard label="Sales" value={formatLkr(stats.sales)} highlight />
            <MetricCard label="Cost of goods" value={formatLkr(stats.cogs)} />
            <MetricCard label="Gross profit" value={formatLkr(stats.gross_profit)} highlight />
            <MetricCard label="Gross margin" value={`${stats.gross_margin_pct.toFixed(1)}%`} />
            <MetricCard label="Money collected" value={formatLkr(stats.collected)} />
            <MetricCard label="Total outstanding" value={formatLkr(stats.total_outstanding)} />
            <MetricCard label="Stock value" value={formatLkr(stats.stock_value)} />
            <MetricCard label="Breakage / spoilage" value={formatLkr(stats.loss_value)} danger={stats.loss_value > 0} />
          </div>

          {/* Trend chart */}
          {stats.daily_trend.length > 0 && (
            <div className="rounded-2xl border border-emerald-900/15 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-3 flex items-center gap-2">
                <TrendingUp className="h-5 w-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <h2 className="text-lg font-bold">Daily Sales &amp; Profit</h2>
              </div>
              <div className="space-y-2">
                {stats.daily_trend.slice(-14).map((d) => (
                  <div key={d.day} className="space-y-1 text-xs">
                    <div className="flex justify-between font-semibold">
                      <span>{d.day}</span>
                      <span>
                        Sales {formatLkr(d.sales, 0)} • Profit {formatLkr(d.profit, 0)}
                      </span>
                    </div>
                    <div className="h-3 w-full overflow-hidden rounded-full bg-emerald-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-emerald-700 dark:bg-emerald-500"
                        style={{ width: `${Math.min(100, (d.sales / maxTrend) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* By product */}
          <div className="rounded-2xl border border-emerald-900/15 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-3 text-lg font-bold">Profit by product</h2>
            <div className="space-y-2">
              {stats.by_product.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-emerald-900/10 p-3 dark:border-slate-800"
                >
                  <div>
                    <p className="font-bold">{p.name}</p>
                    <p className="text-sm text-emerald-900/75 dark:text-slate-300">
                      Sold {formatQty(p.qty, p.unit)} • Sales {formatLkr(p.sales)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-extrabold text-emerald-800 dark:text-emerald-400">
                      {formatLkr(p.profit)}
                    </p>
                    <p className="text-xs font-semibold">{p.margin_pct.toFixed(1)}% margin</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* By customer */}
          {stats.by_customer.length > 0 && (
            <div className="rounded-2xl border border-emerald-900/15 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="mb-3 text-lg font-bold">Profit by customer</h2>
              <div className="space-y-2">
                {stats.by_customer.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-emerald-900/10 p-3 dark:border-slate-800"
                  >
                    <div>
                      <p className="font-bold">{c.name}</p>
                      <p className="text-sm text-emerald-900/75 dark:text-slate-300">
                        Sales {formatLkr(c.sales)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-extrabold text-emerald-800 dark:text-emerald-400">
                        {formatLkr(c.profit)}
                      </p>
                      <p className="text-xs font-semibold">{c.margin_pct.toFixed(1)}% margin</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Low stock & Overdue shops */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-emerald-900/15 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="mb-3 flex items-center gap-2 text-lg font-bold">
                <AlertTriangle className="h-5 w-5 text-amber-600" aria-hidden="true" />
                <span>Low stock</span>
              </h2>
              {stats.low_stock.length === 0 ? (
                <p className="text-sm text-emerald-900/75 dark:text-slate-300">All stock levels are healthy.</p>
              ) : (
                <div className="space-y-2">
                  {stats.low_stock.map((s) => (
                    <div key={s.id} className="flex justify-between rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-950 dark:bg-amber-950/60 dark:text-amber-200">
                      <span>{s.name}</span>
                      <span>{formatQty(s.current_qty, s.unit)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-emerald-900/15 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="mb-3 text-lg font-bold">Top unpaid shops</h2>
              {stats.overdue_shops.length === 0 ? (
                <p className="text-sm text-emerald-900/75 dark:text-slate-300">No unpaid balances.</p>
              ) : (
                <div className="space-y-2">
                  {stats.overdue_shops.map((o) => (
                    <div key={o.id} className="flex items-center justify-between rounded-xl border border-emerald-900/10 p-3 text-sm dark:border-slate-800">
                      <div>
                        <p className="font-bold">{o.name}</p>
                        {o.oldest_delivery_at && (
                          <p className="text-xs text-emerald-900/75 dark:text-slate-400">
                            Since {formatColomboDateTime(o.oldest_delivery_at)}
                          </p>
                        )}
                      </div>
                      <span className="font-extrabold text-emerald-800 dark:text-emerald-400">
                        {formatLkr(o.balance)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  )
}

function MetricCard({
  label,
  value,
  highlight = false,
  danger = false,
}: {
  label: string
  value: string
  highlight?: boolean
  danger?: boolean
}) {
  return (
    <div
      className={`rounded-2xl border bg-white p-4 shadow-xs dark:bg-slate-900 ${
        danger
          ? 'border-red-300 dark:border-red-900/60'
          : 'border-emerald-900/15 dark:border-slate-800'
      }`}
    >
      <p className="text-xs font-semibold uppercase tracking-wide text-emerald-900/70 dark:text-slate-400">
        {label}
      </p>
      <p
        className={`mt-1 text-xl font-extrabold ${
          danger
            ? 'text-red-700 dark:text-red-400'
            : highlight
            ? 'text-emerald-800 dark:text-emerald-400'
            : 'text-emerald-950 dark:text-white'
        }`}
      >
        {value}
      </p>
    </div>
  )
}
