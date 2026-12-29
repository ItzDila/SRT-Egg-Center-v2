import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Download, TrendingUp } from 'lucide-react'
import { EmptyState, ErrorState, LoadingState } from '../../components/PageState'
import { useFeedback } from '../../context/FeedbackContext'
import { translate, useLanguage } from '../../context/LanguageContext'
import { colomboDateOffset, colomboMonthStart, fetchOwnerStats } from '../../lib/stats'
import { downloadStatsCsv } from '../../lib/statsCsv'
import { formatColomboDateTime, formatColomboDay, formatLkr, formatQty, todayColomboDate } from '../../types/masterData'
import type { OwnerStats } from '../../types/stats'

type Preset = 'today' | 'week' | 'month' | 'custom'

export function StatsPage() {
  const { language } = useLanguage()
  const today = todayColomboDate()
  const { notify } = useFeedback()
  const [preset, setPreset] = useState<Preset>('today')
  const [startDate, setStartDate] = useState(today)
  const [endDate, setEndDate] = useState(today)
  const [stats, setStats] = useState<OwnerStats | null>(null)
  const [loadedRange, setLoadedRange] = useState<{ startDate: string; endDate: string } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [dateError, setDateError] = useState<string | null>(null)
  const requestIdRef = useRef(0)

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
    const requestId = ++requestIdRef.current
    if (!startDate || !endDate) {
      setDateError('Choose both a start date and an end date.')
      setLoading(false)
      return
    }
    if (startDate > endDate) {
      setDateError('Start date must be on or before the end date.')
      setLoading(false)
      return
    }
    setDateError(null)
    setLoading(true)
    setError(null)
    try {
      const result = await fetchOwnerStats(startDate, endDate)
      if (requestId !== requestIdRef.current) return
      setStats(result)
      setLoadedRange({ startDate, endDate })
    } catch (err) {
      if (requestId !== requestIdRef.current) return
      setError(err instanceof Error ? err.message : 'Could not load stats.')
    } finally {
      if (requestId === requestIdRef.current) setLoading(false)
    }
  }, [startDate, endDate])

  useEffect(() => {
    void load()
  }, [load])

  const rangeMatches =
    loadedRange !== null && loadedRange.startDate === startDate && loadedRange.endDate === endDate
  const canExport = stats !== null && rangeMatches && !loading && !error && !dateError

  function handleExportCsv() {
    if (!stats || !loadedRange) return
    try {
      const filename = downloadStatsCsv(stats, loadedRange.startDate, loadedRange.endDate)
      notify('success', `Stats CSV downloaded (${filename}).`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not download the stats CSV.')
    }
  }

  const maxTrend = Math.max(
    1,
    ...(stats?.daily_trend.map((d) => Math.max(d.sales, d.collected)) ?? [1])
  )

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-4 border-brand-400 pb-3">
        <div>
          <h1 className="text-2xl font-bold text-brand-950 dark:text-white">{translate('Stats', language)}</h1>
          <p className="text-sm text-brand-900/80 dark:text-slate-300">
            {translate('Sales, cost, gross profit, and balances (Asia/Colombo)', language)}
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          disabled={!canExport}
          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-emerald-800 px-4 py-3 text-base font-bold text-white shadow-xs transition-transform active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Download className="h-5 w-5" aria-hidden="true" />
          <span>{translate('Download CSV', language)}</span>
        </button>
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
                  ? 'bg-brand-800 text-white'
                  : 'border border-brand-900/20 bg-white text-brand-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
              }`}
            >
              {translate(p === 'today' ? 'Today' : p === 'week' ? 'Week' : p === 'month' ? 'Month' : 'Custom', language)}
            </button>
          ))}
        </div>

        {preset === 'custom' && (
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              aria-label={translate('Start date', language)}
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="min-h-12 rounded-xl border border-brand-900/20 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            <input
              type="date"
              aria-label={translate('End date', language)}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="min-h-12 rounded-xl border border-brand-900/20 bg-white px-3 text-base dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>
        )}
      </div>

      {dateError ? (
        <p
          role="alert"
          className="rounded-xl border border-amber-400 bg-amber-50 p-4 text-base font-semibold text-amber-950 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200"
        >
          {dateError}
        </p>
      ) : loading ? (
        <LoadingState message="Calculating stats..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : !stats ? (
        <EmptyState title="No stats available" description="Start recording deliveries to see stats." />
      ) : (
        <>
          <p className="text-sm text-brand-900/75 dark:text-slate-400">
            {formatColomboDay(startDate)} to {formatColomboDay(endDate)} (Asia/Colombo). Voided
            deliveries and payments are excluded.
          </p>

          {/* Summary cards */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MetricCard label={translate('Sales', language)} value={formatLkr(stats.sales)} highlight />
            <MetricCard label={translate('Cost of goods', language)} value={formatLkr(stats.cogs)} />
            <MetricCard label={translate('Gross profit', language)} value={formatLkr(stats.gross_profit)} highlight />
            <MetricCard label={translate('Gross margin', language)} value={`${stats.gross_margin_pct.toFixed(1)}%`} />
            <MetricCard label={translate('Money collected', language)} value={formatLkr(stats.collected)} />
            <MetricCard label={translate('Total outstanding', language)} value={formatLkr(stats.total_outstanding)} />
            <MetricCard label={translate('Stock value', language)} value={formatLkr(stats.stock_value)} />
            <MetricCard label={translate('Breakage / spoilage', language)} value={formatLkr(stats.loss_value)} danger={stats.loss_value > 0} />
          </div>

          {/* Trend chart */}
          {stats.daily_trend.length > 0 && (
            <div className="rounded-2xl border border-brand-900/15 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-3 flex items-center gap-2">
                <TrendingUp className="h-5 w-5 text-brand-700 dark:text-brand-400" aria-hidden="true" />
                <h2 className="text-lg font-bold">{translate('Daily Sales & Profit', language)}</h2>
              </div>
              <div className="space-y-2">
                {stats.daily_trend.slice(-14).map((d) => (
                  <div key={d.day} className="space-y-1 text-xs">
                    <div className="flex justify-between font-semibold">
                      <span>{d.day}</span>
                      <span>
                        {translate('Sales', language)} {formatLkr(d.sales, 0)} • {translate('Profit', language)} {formatLkr(d.profit, 0)}
                      </span>
                    </div>
                    <div className="h-3 w-full overflow-hidden rounded-full bg-brand-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-brand-700 dark:bg-brand-500"
                        style={{ width: `${Math.min(100, (d.sales / maxTrend) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* By product */}
          <div className="rounded-2xl border border-brand-900/15 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-3 text-lg font-bold">{translate('Profit by product', language)}</h2>
            <div className="space-y-2">
              {stats.by_product.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-brand-900/10 p-3 dark:border-slate-800"
                >
                  <div>
                    <p className="font-bold">{p.name}</p>
                    <p className="text-sm text-brand-900/75 dark:text-slate-300">
                      {translate('Sold', language)} {formatQty(p.qty, p.unit)} • {translate('Sales', language)} {formatLkr(p.sales)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-extrabold text-brand-800 dark:text-brand-400">
                      {formatLkr(p.profit)}
                    </p>
                    <p className="text-xs font-semibold">{p.margin_pct.toFixed(1)}% {translate('margin', language)}</p>
                  </div>
                </div>
              ))}
              {stats.by_product.length === 0 && <p className="text-base text-brand-900/75 dark:text-slate-300">{translate('No products found.', language)}</p>}
            </div>
          </div>

          {/* By customer */}
          {stats.by_customer.length > 0 && (
            <div className="rounded-2xl border border-brand-900/15 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="mb-3 text-lg font-bold">{translate('Profit by customer', language)}</h2>
              <div className="space-y-2">
                {stats.by_customer.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-brand-900/10 p-3 dark:border-slate-800"
                  >
                    <div>
                      <p className="font-bold">{c.name}</p>
                      <p className="text-sm text-brand-900/75 dark:text-slate-300">
                        {translate('Sales', language)} {formatLkr(c.sales)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-extrabold text-brand-800 dark:text-brand-400">
                        {formatLkr(c.profit)}
                      </p>
                      <p className="text-xs font-semibold">{c.margin_pct.toFixed(1)}% {translate('margin', language)}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Low stock & Overdue shops */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-brand-900/15 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="mb-3 flex items-center gap-2 text-lg font-bold">
                <AlertTriangle className="h-5 w-5 text-amber-600" aria-hidden="true" />
                <span>{translate('Low stock', language)}</span>
              </h2>
              {stats.low_stock.length === 0 ? (
                <p className="text-sm text-brand-900/75 dark:text-slate-300">{translate('All stock levels are healthy.', language)}</p>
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

            <div className="rounded-2xl border border-brand-900/15 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="mb-1 text-lg font-bold">{translate('Overdue shops', language)}</h2>
              <p className="mb-3 text-xs text-brand-900/75 dark:text-slate-400">
                Unpaid for more than 7 days. Payments are applied to the oldest bill first; an opening
                balance counts from the day the customer was added.
              </p>
              {stats.overdue_shops.length === 0 ? (
                <p className="text-sm text-brand-900/75 dark:text-slate-300">
                  No shop is more than 7 days overdue.
                </p>
              ) : (
                <div className="space-y-2">
                  {stats.overdue_shops.map((o) => (
                    <div key={o.id} className="flex items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50/60 p-3 text-sm dark:border-amber-900/60 dark:bg-amber-950/30">
                      <div className="min-w-0">
                        <p className="font-bold">{o.name}</p>
                        <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                          {o.days_overdue} {o.days_overdue === 1 ? 'day' : 'days'} overdue
                        </p>
                        {o.oldest_unpaid_at && (
                          <p className="text-xs text-brand-900/75 dark:text-slate-400">
                            Oldest unpaid: {formatColomboDateTime(o.oldest_unpaid_at)}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 font-extrabold text-brand-800 dark:text-brand-400">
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
          : 'border-brand-900/15 dark:border-slate-800'
      }`}
    >
      <p className="text-xs font-semibold uppercase tracking-wide text-brand-900/70 dark:text-slate-400">
        {label}
      </p>
      <p
        className={`mt-1 text-xl font-extrabold ${
          danger
            ? 'text-red-700 dark:text-red-400'
            : highlight
            ? 'text-brand-800 dark:text-brand-400'
            : 'text-brand-950 dark:text-white'
        }`}
      >
        {value}
      </p>
    </div>
  )
}
