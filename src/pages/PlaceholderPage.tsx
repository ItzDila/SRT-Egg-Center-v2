import { useState } from 'react'
import { ArrowLeft, ClipboardList, Download, Factory, PlusCircle, Store } from 'lucide-react'
import { Link } from 'react-router-dom'
import { NewDeliveryModal } from '../components/NewDeliveryModal'
import { OfflineQueuePanel } from '../components/OfflineQueuePanel'
import { EmptyState, ErrorState, LoadingState } from '../components/PageState'
import { useFeedback } from '../context/FeedbackContext'
import { exportAllTablesBackupCsv } from '../lib/backupExport'

type DemoState = 'empty' | 'loading' | 'error'

export function PlaceholderScreen({
  title,
  subtitle,
  emptyTitle,
  emptyDescription,
  backTo,
}: {
  title: string
  subtitle: string
  emptyTitle: string
  emptyDescription: string
  backTo?: string
}) {
  const [viewState, setViewState] = useState<DemoState>('empty')

  return (
    <section className="space-y-4">
      <div className="flex items-center gap-3 border-b-4 border-amber-400 pb-3">
        {backTo && (
          <Link
            to={backTo}
            aria-label="Go back"
            className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-emerald-900/20 bg-white text-emerald-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </Link>
        )}
        <div>
          <h1 className="text-2xl font-bold text-emerald-950 dark:text-white">{title}</h1>
          <p className="text-sm text-emerald-900/80 dark:text-slate-300">{subtitle}</p>
        </div>
      </div>

      {viewState === 'loading' && <LoadingState message={`Loading ${title.toLowerCase()}...`} />}

      {viewState === 'error' && (
        <ErrorState
          message={`Could not load ${title.toLowerCase()} right now.`}
          onRetry={() => setViewState('empty')}
        />
      )}

      {viewState === 'empty' && (
        <EmptyState title={emptyTitle} description={emptyDescription} />
      )}

      <div className="flex flex-wrap gap-2 pt-2">
        <button
          type="button"
          onClick={() => setViewState('empty')}
          className="min-h-12 flex-1 rounded-xl border border-emerald-900/20 bg-white px-3 text-sm font-semibold text-emerald-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          Empty state
        </button>
        <button
          type="button"
          onClick={() => setViewState('loading')}
          className="min-h-12 flex-1 rounded-xl border border-emerald-900/20 bg-white px-3 text-sm font-semibold text-emerald-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          Loading state
        </button>
        <button
          type="button"
          onClick={() => setViewState('error')}
          className="min-h-12 flex-1 rounded-xl border border-emerald-900/20 bg-white px-3 text-sm font-semibold text-emerald-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          Error state
        </button>
      </div>
    </section>
  )
}

export function OwnerMorePage() {
  const { notify } = useFeedback()
  const [exporting, setExporting] = useState(false)

  async function handleBackup() {
    setExporting(true)
    try {
      const count = await exportAllTablesBackupCsv()
      notify('success', `Backup downloaded (${count} rows across all tables).`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Backup export failed.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <section className="space-y-4">
      <div className="border-b-4 border-amber-400 pb-3">
        <h1 className="text-2xl font-bold text-emerald-950 dark:text-white">More</h1>
        <p className="text-sm text-emerald-900/80 dark:text-slate-300">Suppliers, customers, and weekly backup</p>
      </div>

      <div className="space-y-3">
        <Link
          to="/owner/suppliers"
          className="flex min-h-16 items-center gap-4 rounded-2xl border border-emerald-900/15 bg-white px-5 py-4 text-lg font-bold text-emerald-950 shadow-xs transition-transform active:scale-[0.99] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
        >
          <Factory className="h-6 w-6 text-emerald-800 dark:text-emerald-400" aria-hidden="true" />
          <span>Suppliers</span>
        </Link>

        <Link
          to="/owner/customers"
          className="flex min-h-16 items-center gap-4 rounded-2xl border border-emerald-900/15 bg-white px-5 py-4 text-lg font-bold text-emerald-950 shadow-xs transition-transform active:scale-[0.99] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
        >
          <Store className="h-6 w-6 text-emerald-800 dark:text-emerald-400" aria-hidden="true" />
          <span>Customers</span>
        </Link>

        <button
          type="button"
          disabled={exporting}
          onClick={() => void handleBackup()}
          className="flex min-h-16 w-full items-center gap-4 rounded-2xl border border-emerald-900/15 bg-white px-5 py-4 text-left text-lg font-bold text-emerald-950 shadow-xs transition-transform active:scale-[0.99] disabled:opacity-60 dark:border-slate-800 dark:bg-slate-900 dark:text-white"
        >
          <Download className="h-6 w-6 text-emerald-800 dark:text-emerald-400" aria-hidden="true" />
          <span>{exporting ? 'Exporting backup...' : 'Export Weekly Backup (CSV)'}</span>
        </button>
      </div>
    </section>
  )
}

export function DeliveryHomePage() {
  const [newOpen, setNewOpen] = useState(false)

  return (
    <section className="space-y-4">
      <div className="border-b-4 border-amber-400 pb-3">
        <h1 className="text-2xl font-bold text-emerald-950 dark:text-white">Morning Delivery</h1>
        <p className="text-sm text-emerald-900/80 dark:text-slate-300">Record a shop delivery or check your list</p>
      </div>

      <button
        type="button"
        onClick={() => setNewOpen(true)}
        className="flex min-h-20 w-full items-center justify-center gap-3 rounded-2xl bg-emerald-800 px-6 py-5 text-xl font-bold text-white shadow-sm transition-transform active:scale-[0.99]"
      >
        <PlusCircle className="h-7 w-7" aria-hidden="true" />
        <span>New delivery</span>
      </button>

      <Link
        to="/delivery/mine"
        className="flex min-h-14 w-full items-center justify-center gap-3 rounded-2xl border border-emerald-900/20 bg-white px-5 py-4 text-lg font-bold text-emerald-950 shadow-xs transition-transform active:scale-[0.99] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
      >
        <ClipboardList className="h-6 w-6 text-emerald-800 dark:text-emerald-400" aria-hidden="true" />
        <span>My deliveries</span>
      </Link>

      <OfflineQueuePanel />

      {newOpen && <NewDeliveryModal onClose={() => setNewOpen(false)} />}
    </section>
  )
}
