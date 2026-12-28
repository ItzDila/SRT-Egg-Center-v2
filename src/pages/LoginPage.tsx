import { useState, type FormEvent } from 'react'
import { AlertCircle, Egg, Eye, EyeOff, Loader2, LogIn } from 'lucide-react'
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
    try {
      await signIn(email, password)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col justify-center bg-emerald-50 px-4 py-8 text-emerald-950 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto w-full max-w-md space-y-6 rounded-2xl border border-emerald-900/15 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex justify-end">
          <ThemeToggleButton />
        </div>

        <div className="flex flex-col items-center gap-2 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-800 text-amber-300 shadow-xs">
            <Egg className="h-9 w-9" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-emerald-950 dark:text-white">
            SRT Egg Center
          </h1>
          <p className="text-base text-emerald-900/80 dark:text-slate-300">
            Sign in with the email and password given by the owner.
          </p>
        </div>

        {!isSupabaseConfigured && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-amber-400 bg-amber-50 p-4 text-sm font-medium text-amber-950 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
            <span>
              Server settings are missing. Copy <code>.env.example</code> to <code>.env.local</code> and add your Supabase URL and anon key.
            </span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-red-300 bg-red-50 p-4 text-base font-medium text-red-900 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-200"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700 dark:text-red-400" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <label htmlFor="login-email" className="block text-base font-semibold text-emerald-950 dark:text-slate-100">
              Email
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              inputMode="email"
              required
              value={email}
              onChange={(e) => {
                if (error) clearError()
                setEmail(e.target.value)
              }}
              placeholder="name@example.com"
              className="min-h-12 w-full rounded-xl border border-emerald-900/25 bg-white px-4 py-3 text-base text-emerald-950 placeholder:text-emerald-900/40 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/25 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-400"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="login-password" className="block text-base font-semibold text-emerald-950 dark:text-slate-100">
              Password
            </label>
            <div className="flex gap-2">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => {
                  if (error) clearError()
                  setPassword(e.target.value)
                }}
                placeholder="Enter password"
                className="min-h-12 min-w-0 flex-1 rounded-xl border border-emerald-900/25 bg-white px-4 py-3 text-base text-emerald-950 placeholder:text-emerald-900/40 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/25 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                className="inline-flex min-h-12 min-w-12 items-center justify-center gap-1.5 rounded-xl border border-emerald-900/25 bg-emerald-50 px-3 text-sm font-semibold text-emerald-950 transition-transform active:scale-[0.99] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {showPassword ? (
                  <>
                    <EyeOff className="h-5 w-5" aria-hidden="true" />
                    <span>Hide</span>
                  </>
                ) : (
                  <>
                    <Eye className="h-5 w-5" aria-hidden="true" />
                    <span>Show</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-emerald-800 px-5 py-3 text-lg font-bold text-white shadow-xs transition-transform active:scale-[0.99] disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                <span>Signing in...</span>
              </>
            ) : (
              <>
                <LogIn className="h-5 w-5" aria-hidden="true" />
                <span>Sign in</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  )
}
