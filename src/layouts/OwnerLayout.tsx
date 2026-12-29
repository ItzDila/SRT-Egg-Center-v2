import { BarChart3, Boxes, Factory, HandCoins, LogOut, Menu, ShieldCheck, Store, Truck, Users } from 'lucide-react'
import { NavLink, Outlet } from 'react-router-dom'
import { UserAvatar } from '../components/UserAvatar'
import { ContextHelp } from '../components/ContextHelp'
import { useAuth } from '../context/AuthContext'
import { ThemeToggleButton } from '../context/ThemeContext'
import { LanguageToggleButton } from '../context/LanguageContext'
import { translate, useLanguage } from '../context/LanguageContext'

const mobileNavItems = [
  { to: '/owner/stats', label: 'Home', icon: BarChart3 },
  { to: '/owner/deliver', label: 'Deliver', icon: Truck },
  { to: '/owner/collect', label: 'Collect', icon: HandCoins },
  { to: '/owner/stock', label: 'Stock', icon: Boxes },
  { to: '/owner/more', label: 'More', icon: Menu },
] as const

const desktopNavItems = [
  { to: '/owner/stats', label: 'Overview', icon: BarChart3 },
  { to: '/owner/deliver', label: 'Deliveries', icon: Truck },
  { to: '/owner/collect', label: 'Collections', icon: HandCoins },
  { to: '/owner/stock', label: 'Stock', icon: Boxes },
  { to: '/owner/customers', label: 'Customers', icon: Store },
  { to: '/owner/suppliers', label: 'Suppliers', icon: Factory },
  { to: '/owner/users', label: 'Users', icon: Users },
] as const

export function OwnerLayout() {
  const { profile, signOut } = useAuth()
  const { language } = useLanguage()

  return (
    <div className="app-shell min-h-screen bg-slate-50 text-slate-950 dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-xl dark:border-slate-800 dark:bg-slate-950/90">
        <div className="mx-auto flex h-[4.5rem] max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <div className="brand-mark flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-sm" aria-hidden="true"><span className="text-lg font-black">S</span></div>
            <div className="hidden min-w-0 sm:block"><p className="truncate text-sm font-bold tracking-tight">SRT Egg Center</p><p className="text-xs text-slate-500 dark:text-slate-400">Business workspace</p></div>
            <div className="mx-1 hidden h-8 w-px bg-slate-200 lg:block dark:bg-slate-800" />
            <div className="hidden min-w-0 md:flex md:items-center md:gap-2"><UserAvatar name={profile?.full_name ?? 'Owner'} role="owner" size="sm" /><span className="max-w-40 truncate text-sm font-semibold text-slate-700 dark:text-slate-200">{profile?.full_name ?? 'Owner'}</span><span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">OWNER</span></div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <ContextHelp />
            <LanguageToggleButton />
            <ThemeToggleButton />
            <button type="button" onClick={() => void signOut()} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-900" aria-label="Log out"><LogOut className="h-4 w-4" aria-hidden="true" /><span className="hidden sm:inline">Log out</span></button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-[1440px] gap-7 px-4 py-5 pb-28 sm:px-6 lg:gap-10 lg:px-8 lg:py-8 lg:pb-10">
        <aside className="hidden w-56 shrink-0 lg:block">
          <div className="sticky top-24">
            <p className="mb-3 px-3 text-[11px] font-bold uppercase tracking-[0.16em] text-slate-400">Workspace</p>
            <nav aria-label="Owner desktop navigation" className="space-y-1">
              {desktopNavItems.map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} className={({ isActive }) => `group flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors ${isActive ? 'bg-brand-50 text-brand-800 ring-1 ring-brand-200/70 dark:bg-brand-950/50 dark:text-brand-200 dark:ring-brand-900' : 'text-slate-600 hover:bg-white hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-900 dark:hover:text-white'}`}><Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" /><span>{translate(label, language)}</span></NavLink>)}
            </nav>
            <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"><div className="mb-2 flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white"><ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />Secure workspace</div><p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">Account access is managed by your owner team.</p></div>
          </div>
        </aside>

        <main className="min-w-0 flex-1"><div className="mx-auto w-full max-w-5xl"><Outlet /></div></main>
      </div>

      <nav aria-label="Owner navigation" className="mobile-nav fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/80 bg-white/95 px-2 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] shadow-[0_-8px_28px_rgba(15,23,42,0.06)] backdrop-blur-xl lg:hidden dark:border-slate-800 dark:bg-slate-950/95">
        <div className="mx-auto grid max-w-xl grid-cols-5 gap-1">{mobileNavItems.map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} className={({ isActive }) => `flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[10px] font-semibold transition-colors ${isActive ? 'bg-brand-50 text-brand-800 dark:bg-brand-950/60 dark:text-brand-200' : 'text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-900'}`}><Icon className="h-[19px] w-[19px]" aria-hidden="true" /><span>{translate(label, language)}</span></NavLink>)}</div>
      </nav>
    </div>
  )
}
