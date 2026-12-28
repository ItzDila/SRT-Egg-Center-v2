import { BarChart3, Boxes, Factory, HandCoins, LogOut, Menu, Store, Truck } from 'lucide-react'
import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useFeedback } from '../context/FeedbackContext'
import { ThemeToggleButton } from '../context/ThemeContext'
import { getPendingQueueCount } from '../lib/offlineDb'

const mobileNavItems = [
  { to: '/owner/stats', label: 'Stats', icon: BarChart3 },
  { to: '/owner/deliver', label: 'Deliver', icon: Truck },
  { to: '/owner/collect', label: 'Collect', icon: HandCoins },
  { to: '/owner/stock', label: 'Stock', icon: Boxes },
  { to: '/owner/more', label: 'More', icon: Menu },
] as const

const desktopNavItems = [
  { to: '/owner/stats', label: 'Stats', icon: BarChart3 },
  { to: '/owner/deliver', label: 'Deliver', icon: Truck },
  { to: '/owner/collect', label: 'Collect', icon: HandCoins },
  { to: '/owner/stock', label: 'Stock', icon: Boxes },
  { to: '/owner/customers', label: 'Customers', icon: Store },
  { to: '/owner/suppliers', label: 'Suppliers', icon: Factory },
] as const

export function OwnerLayout() {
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
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
              SRT Egg Center
            </p>
            <p className="truncate text-base font-bold text-emerald-950 dark:text-white">
              {profile?.full_name ?? 'Owner'}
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

      <div className="mx-auto flex max-w-6xl gap-6 px-4 py-4 pb-28 md:pb-8">
        <aside className="hidden w-56 shrink-0 md:block">
          <nav aria-label="Owner desktop navigation" className="sticky top-24 space-y-1.5">
            {desktopNavItems.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  `flex min-h-12 items-center gap-3 rounded-xl px-4 py-3 text-base font-semibold transition-colors ${
                    isActive
                      ? 'bg-amber-400 text-emerald-950'
                      : 'text-emerald-900 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-800'
                  }`
                }
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </aside>

        <main className="min-w-0 flex-1">
          <Outlet />
        </main>
      </div>

      <nav
        aria-label="Owner navigation"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-emerald-900/15 bg-white px-2 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:hidden dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5 gap-1">
          {mobileNavItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-xs font-semibold transition-colors ${
                  isActive
                    ? 'bg-amber-400 text-emerald-950'
                    : 'text-emerald-900 hover:bg-emerald-50 dark:text-slate-200 dark:hover:bg-slate-800'
                }`
              }
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}
