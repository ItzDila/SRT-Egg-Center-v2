import { LogOut } from 'lucide-react'
import { Outlet } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useFeedback } from '../context/FeedbackContext'
import { ThemeToggleButton } from '../context/ThemeContext'
import { getPendingQueueCount } from '../lib/offlineDb'

export function DeliveryLayout() {
  const { profile, signOut } = useAuth()
  const { confirm } = useFeedback()

  async function handleLogout() {
    const pendingCount = await getPendingQueueCount().catch(() => 0)
    if (pendingCount > 0) {
      const ok = await confirm({
        title: 'Offline deliveries waiting',
        message: `You have ${pendingCount} offline ${pendingCount === 1 ? 'delivery' : 'deliveries'} not yet synced. Log out anyway?`,
        confirmLabel: 'Log out',
        tone: 'danger',
      })
      if (!ok) return
    }
    await signOut()
  }

  return (
    <div className="min-h-screen bg-emerald-50 text-emerald-950 dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-20 border-b border-emerald-900/15 bg-white/95 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
              SRT Egg Center
            </p>
            <p className="truncate text-base font-bold text-emerald-950 dark:text-white">
              {profile?.full_name ?? 'Delivery'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggleButton />
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex min-h-12 shrink-0 items-center gap-2 rounded-xl border border-emerald-900/20 bg-emerald-50 px-4 py-2 text-base font-semibold text-emerald-950 transition-transform active:scale-[0.99] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <LogOut className="h-5 w-5" aria-hidden="true" />
              <span>Log out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl p-4 pb-10">
        <Outlet />
      </main>
    </div>
  )
}
