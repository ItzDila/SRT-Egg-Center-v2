import { ClipboardList, LogOut, Truck } from 'lucide-react'
import { NavLink, Outlet } from 'react-router-dom'
import { UserAvatar } from '../components/UserAvatar'
import { ContextHelp } from '../components/ContextHelp'
import { useAuth } from '../context/AuthContext'
import { ThemeToggleButton } from '../context/ThemeContext'
import { LanguageToggleButton, translate, useLanguage } from '../context/LanguageContext'

export function DeliveryLayout() {
  const { profile, signOut } = useAuth()
  const { language } = useLanguage()

  return (
    <div className="app-shell min-h-screen bg-slate-50 text-slate-950 dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-xl dark:border-slate-800 dark:bg-slate-950/90">
        <div className="mx-auto flex h-[4.5rem] max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="brand-mark flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"><Truck className="h-5 w-5" aria-hidden="true" /></div>
            <div className="min-w-0"><p className="truncate text-sm font-bold tracking-tight">SRT Egg Center</p><p className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400"><UserAvatar name={profile?.full_name ?? 'Delivery'} role="delivery" size="sm" /><span className="truncate">{profile?.full_name ?? 'Delivery'} · Delivery</span></p></div>
          </div>
          <div className="flex shrink-0 items-center gap-2"><ContextHelp /><LanguageToggleButton /><ThemeToggleButton /><button type="button" onClick={() => void signOut()} aria-label="Log out" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-900"><LogOut className="h-4 w-4" aria-hidden="true" /><span className="hidden sm:inline">Log out</span></button></div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-5 pb-24 sm:px-6 sm:py-8 lg:pb-10"><Outlet /></main>
      <nav aria-label="Delivery navigation" className="mobile-nav fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/80 bg-white/95 px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] shadow-[0_-8px_28px_rgba(15,23,42,0.06)] backdrop-blur-xl lg:hidden dark:border-slate-800 dark:bg-slate-950/95">
        <div className="mx-auto grid max-w-sm grid-cols-2 gap-2">
          <NavLink to="/delivery" end className={({ isActive }) => `flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl px-2 font-semibold ${isActive ? 'bg-brand-50 text-brand-800 dark:bg-brand-950/60 dark:text-brand-200' : 'text-slate-500 dark:text-slate-400'}`}>
            <Truck className="h-5 w-5" aria-hidden="true" /><span>{translate('Deliver', language)}</span>
          </NavLink>
          <NavLink to="/delivery/mine" className={({ isActive }) => `flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl px-2 font-semibold ${isActive ? 'bg-brand-50 text-brand-800 dark:bg-brand-950/60 dark:text-brand-200' : 'text-slate-500 dark:text-slate-400'}`}>
            <ClipboardList className="h-5 w-5" aria-hidden="true" /><span>{translate('History', language)}</span>
          </NavLink>
        </div>
      </nav>
    </div>
  )
}
