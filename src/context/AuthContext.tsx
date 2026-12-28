import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase'
import type { AuthStatus, Profile, UserRole } from '../types/auth'

export interface AuthContextValue {
  status: AuthStatus
  session: Session | null
  profile: Profile | null
  error: string | null
  clearError: () => void
  signIn: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function homePathForRole(role: UserRole): string {
  return role === 'owner' ? '/owner/stats' : '/delivery'
}

function friendlyAuthError(rawMessage: string): string {
  const msg = rawMessage.toLowerCase()
  if (msg.includes('invalid login credentials') || msg.includes('invalid_credentials')) {
    return 'Wrong email or password. Please check and try again.'
  }
  if (msg.includes('email not confirmed')) {
    return 'Your account email is not confirmed yet. Ask the owner to confirm it.'
  }
  if (msg.includes('network') || msg.includes('fetch')) {
    return 'Cannot reach the server. Please check your internet connection and try again.'
  }
  if (msg.includes('too many requests') || msg.includes('rate limit')) {
    return 'Too many attempts. Please wait a minute and try again.'
  }
  return 'Could not sign in right now. Please try again.'
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(isSupabaseConfigured ? 'loading' : 'unauthenticated')
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [error, setError] = useState<string | null>(null)

  const clearError = useCallback(() => setError(null), [])

  const loadProfileForSession = useCallback(async (nextSession: Session | null): Promise<boolean> => {
    if (!nextSession) {
      setSession(null)
      setProfile(null)
      setStatus('unauthenticated')
      return false
    }

    const supabase = getSupabaseClient()
    const { data, error: profileError } = await supabase
      .from('profiles')
      .select('id, full_name, role, active, created_at, updated_at')
      .eq('id', nextSession.user.id)
      .maybeSingle()

    if (profileError) {
      setError('Could not load your account details. Please check your connection and try again.')
      setSession(null)
      setProfile(null)
      setStatus('unauthenticated')
      return false
    }

    if (!data) {
      await supabase.auth.signOut()
      setError('Your account is not set up yet. Please contact the owner.')
      setSession(null)
      setProfile(null)
      setStatus('unauthenticated')
      return false
    }

    if (!data.active) {
      await supabase.auth.signOut()
      setError('Account disabled. Contact the owner.')
      setSession(null)
      setProfile(null)
      setStatus('unauthenticated')
      return false
    }

    setSession(nextSession)
    setProfile(data as Profile)
    setStatus('authenticated')
    return true
  }, [])

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setStatus('unauthenticated')
      return
    }

    const supabase = getSupabaseClient()
    let active = true

    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return
      if (sessionError) {
        setError('Could not restore your login. Please sign in again.')
        setStatus('unauthenticated')
        return
      }
      void loadProfileForSession(data.session)
    })

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return
      void loadProfileForSession(nextSession)
    })

    return () => {
      active = false
      listener.subscription.unsubscribe()
    }
  }, [loadProfileForSession])

  const signIn = useCallback(
    async (email: string, password: string): Promise<{ ok: boolean; error?: string }> => {
      setError(null)
      if (!isSupabaseConfigured) {
        const msg = 'App is not connected to Supabase yet. Check .env settings.'
        setError(msg)
        return { ok: false, error: msg }
      }

      const cleanEmail = email.trim()
      if (!cleanEmail || !password) {
        const msg = 'Please enter both your email and password.'
        setError(msg)
        return { ok: false, error: msg }
      }

      const supabase = getSupabaseClient()
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      })

      if (signInError || !data.session) {
        const msg = friendlyAuthError(signInError?.message ?? '')
        setError(msg)
        return { ok: false, error: msg }
      }

      const active = await loadProfileForSession(data.session)
      return active ? { ok: true } : { ok: false }
    },
    [loadProfileForSession]
  )

  // Database rules cut a deactivated account off immediately. This also signs out an
  // already-open tab: re-check when the app regains focus, the tab becomes visible,
  // and once a minute while it stays open. Transient network errors are ignored here.
  const sessionUserId = session?.user.id ?? null
  useEffect(() => {
    if (!isSupabaseConfigured || status !== 'authenticated' || !sessionUserId) return

    const supabase = getSupabaseClient()
    let cancelled = false
    const isCancelled = () => cancelled

    async function checkProfileStillActive() {
      const { data, error: checkError } = await supabase
        .from('profiles')
        .select('active')
        .eq('id', sessionUserId)
        .maybeSingle()
      if (isCancelled() || checkError) return
      if (data && data.active) return

      // Set the message first: signOut() fires onAuthStateChange, which resets the
      // session/status (and cleans up this effect) before signOut() resolves.
      setError(
        data
          ? 'Account disabled. Contact the owner.'
          : 'Your account is not set up yet. Please contact the owner.'
      )
      await supabase.auth.signOut()
      if (isCancelled()) return
      setSession(null)
      setProfile(null)
      setStatus('unauthenticated')
    }

    const timer = window.setInterval(() => void checkProfileStillActive(), 60_000)
    const onFocus = () => void checkProfileStillActive()
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void checkProfileStillActive()
    }

    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [status, sessionUserId])

  const signOut = useCallback(async () => {
    setError(null)
    if (isSupabaseConfigured) {
      await getSupabaseClient().auth.signOut()
    }
    setSession(null)
    setProfile(null)
    setStatus('unauthenticated')
  }, [])

  const refreshProfile = useCallback(async () => {
    if (!isSupabaseConfigured || !session) return
    await loadProfileForSession(session)
  }, [loadProfileForSession, session])

  return (
    <AuthContext.Provider
      value={{
        status,
        session,
        profile,
        error,
        clearError,
        signIn,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider')
  }
  return ctx
}
