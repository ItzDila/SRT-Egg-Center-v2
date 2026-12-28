import { useState } from 'react'
import { ChevronRight, Download, Factory, Store, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useFeedback } from '../../context/FeedbackContext'
import { exportAllTablesBackupCsv } from '../../lib/backupExport'

const moreLinks = [
  {
    to: '/owner/suppliers',
    label: 'Suppliers',
    description: 'Farms and oil suppliers',
    icon: Factory,
  },
  {
    to: '/owner/customers',
    label: 'Customers',
    description: 'Shops, restaurants, and custom prices',
    icon: Store,
  },
  {
    to: '/owner/users',
    label: 'Users',
    description: 'Owner and delivery accounts',
    icon: Users,
  },
] as const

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
      <div className="border-b-4 border-brand-400 pb-3">
        <h1 className="text-2xl font-bold text-brand-950 dark:text-white">More</h1>
        <p className="text-sm text-brand-900/80 dark:text-slate-300">
          Suppliers, customers, users, and weekly backup
        </p>
      </div>

      <div className="space-y-3">
        {moreLinks.map(({ to, label, description, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            className="flex min-h-16 items-center gap-4 rounded-2xl border border-brand-900/15 bg-white px-4 py-4 text-brand-950 shadow-xs transition-transform active:scale-[0.99] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-800 dark:bg-slate-800 dark:text-brand-300">
              <Icon className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-lg font-bold">{label}</span>
              <span className="block text-sm font-normal text-brand-900/75 dark:text-slate-300">
                {description}
              </span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-brand-900/40 dark:text-slate-500" aria-hidden="true" />
          </Link>
        ))}

        <button
          type="button"
          disabled={exporting}
          onClick={() => void handleBackup()}
          className="flex min-h-16 w-full items-center gap-4 rounded-2xl border border-brand-900/15 bg-white px-4 py-4 text-left text-brand-950 shadow-xs transition-transform active:scale-[0.99] disabled:opacity-60 dark:border-slate-800 dark:bg-slate-900 dark:text-white"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
            <Download className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-bold">
              {exporting ? 'Exporting backup...' : 'Export Weekly Backup (CSV)'}
            </span>
            <span className="block text-sm font-normal text-brand-900/75 dark:text-slate-300">
              Download all business tables to your phone or laptop
            </span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-brand-900/40 dark:text-slate-500" aria-hidden="true" />
        </button>
      </div>
    </section>
  )
}
