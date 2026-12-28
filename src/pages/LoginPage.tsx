import { useState, type FormEvent } from 'react'
import { AlertCircle, ArrowRight, Check, Egg, Eye, EyeOff, Loader2, LockKeyhole, ShieldCheck } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { ThemeToggleButton } from '../context/ThemeContext'
import { isSupabaseConfigured } from '../lib/supabase'

export function LoginPage() {
  const { signIn, error, clearError } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    try { await signIn(email, password) } finally { setSubmitting(false) }
  }

  return (
    <main className="relative flex min-h-[100svh] items-center justify-center overflow-hidden bg-[#f7f8fa] px-4 py-8 text-slate-950 dark:bg-slate-950 dark:text-slate-100 sm:px-8">
      <h1 className="sr-only">SRT Egg Center</h1>
      <div aria-hidden="true" className="pointer-events-none absolute -top-48 -left-40 h-[30rem] w-[30rem] rounded-full bg-brand-100/70 blur-3xl dark:bg-brand-950/30" />
      <div aria-hidden="true" className="pointer-events-none absolute -right-48 -bottom-56 h-[34rem] w-[34rem] rounded-full bg-emerald-100/70 blur-3xl dark:bg-emerald-950/20" />
      <div className="absolute top-4 right-4 z-10 sm:top-6 sm:right-6"><ThemeToggleButton /></div>

      <div className="relative grid w-full max-w-5xl overflow-hidden rounded-[1.75rem] border border-slate-200/80 bg-white shadow-[0_28px_90px_rgba(15,23,42,0.12)] dark:border-slate-800 dark:bg-slate-900 lg:grid-cols-[1fr_0.92fr]">
        <section className="relative hidden min-h-[600px] flex-col justify-between overflow-hidden bg-[#182a25] p-10 text-white lg:flex xl:p-14">
          <div aria-hidden="true" className="absolute inset-0 opacity-20" style={{ backgroundImage: 'radial-gradient(#d8e8d8 1px, transparent 1px)', backgroundSize: '24px 24px' }} />
          <div aria-hidden="true" className="absolute -right-20 -bottom-24 h-80 w-80 rounded-full border border-white/15" />
          <div aria-hidden="true" className="absolute -right-8 -bottom-12 h-56 w-56 rounded-full border border-white/15" />
          <div className="relative flex items-center gap-3"><div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/15"><Egg className="h-6 w-6 text-amber-200" aria-hidden="true" /></div><div><p className="font-bold tracking-tight">SRT Egg Center</p><p className="text-xs text-white/60">Business workspace</p></div></div>
          <div className="relative max-w-md"><p className="mb-4 text-xs font-bold uppercase tracking-[0.22em] text-emerald-200">A better view of your business</p><h2 className="text-4xl font-semibold leading-[1.12] tracking-tight xl:text-5xl">Your daily operations, in one place.</h2><p className="mt-5 max-w-sm text-base leading-relaxed text-white/70">Manage deliveries, collections, stock, and your team with a clear picture of what is happening.</p><div className="mt-9 space-y-3 text-sm text-white/80"><p className="flex items-center gap-2"><Check className="h-4 w-4 text-emerald-300" aria-hidden="true" />Built for your team’s daily workflow</p><p className="flex items-center gap-2"><Check className="h-4 w-4 text-emerald-300" aria-hidden="true" />Private access for each team member</p></div></div>
          <p className="relative text-xs text-white/45">SRT Egg Center · Sri Lanka</p>
        </section>

        <section className="flex min-h-[100svh] flex-col justify-center p-6 sm:min-h-0 sm:p-10 lg:p-12 xl:p-14">
          <div className="mx-auto w-full max-w-sm">
            <div className="mb-8 flex items-center gap-3 lg:hidden"><div className="brand-mark flex h-11 w-11 items-center justify-center rounded-xl text-white"><Egg className="h-6 w-6" aria-hidden="true" /></div><div><p className="font-bold tracking-tight">SRT Egg Center</p><p className="text-xs text-slate-500 dark:text-slate-400">Business workspace</p></div></div>
            <div className="mb-8"><p className="text-sm font-semibold text-brand-800 dark:text-brand-300">Welcome back</p><h2 className="mt-1 text-3xl font-bold tracking-tight">Sign in</h2><p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-slate-400">Use the email and password provided by your owner.</p></div>

            {!isSupabaseConfigured && <div role="alert" className="mb-5 flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"><AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /><span>Server settings are missing. Configure the Supabase URL and public key in the app environment.</span></div>}
            {error && <div role="alert" className="mb-5 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200"><AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /><span>{error}</span></div>}

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
              <div className="space-y-2"><label htmlFor="login-email" className="block text-sm font-semibold">Email address</label><input id="login-email" type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => { if (error) clearError(); setEmail(e.target.value) }} placeholder="name@example.com" className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-4 text-base text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-brand-600 focus:ring-4 focus:ring-brand-100 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:ring-brand-950/60" /></div>
              <div className="space-y-2"><label htmlFor="login-password" className="block text-sm font-semibold">Password</label><div className="relative"><input id="login-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(e) => { if (error) clearError(); setPassword(e.target.value) }} placeholder="Enter your password" className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-4 pr-14 text-base text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-brand-600 focus:ring-4 focus:ring-brand-100 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:ring-brand-950/60" /><button type="button" onClick={() => setShowPassword((prev) => !prev)} aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} className="absolute inset-y-0 right-1 flex w-11 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">{showPassword ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}</button></div></div>
              <button type="submit" disabled={submitting || !isSupabaseConfigured} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-800 px-5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-900 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:opacity-60">{submitting ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /><span>Signing in…</span></> : <><span>Sign in</span><ArrowRight className="h-4 w-4" aria-hidden="true" /></>}</button>
            </form>
            <div className="mt-7 flex items-center justify-center gap-2 border-t border-slate-100 pt-5 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400"><LockKeyhole className="h-3.5 w-3.5" aria-hidden="true" /><span>Private, secure team access</span><ShieldCheck className="ml-1 h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" /></div>
          </div>
        </section>
      </div>
    </main>
  )
}
