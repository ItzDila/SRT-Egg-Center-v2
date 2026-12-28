import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { AlertCircle, CheckCircle2, HelpCircle, Loader2, X } from 'lucide-react'

export interface ConfirmOptions {
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  tone?: 'primary' | 'danger'
}

interface ToastItem {
  id: number
  type: 'success' | 'error'
  message: string
}

interface PendingConfirm extends ConfirmOptions {
  resolve: (ok: boolean) => void
}

interface FeedbackContextValue {
  confirm: (options: ConfirmOptions) => Promise<boolean>
  notify: (type: 'success' | 'error', message: string) => void
}

const FeedbackContext = createContext<FeedbackContextValue | null>(null)

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingConfirm | null>(null)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const toastIdRef = useRef(1)

  const notify = useCallback((type: 'success' | 'error', message: string) => {
    const id = toastIdRef.current++
    setToasts((prev) => [...prev.slice(-2), { id, type, message }])
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, type === 'error' ? 6000 : 3500)
  }, [])

  const confirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    return new Promise((resolve) => {
      setPending({ ...options, resolve })
    })
  }, [])

  function handleDecision(accepted: boolean) {
    if (!pending) return
    pending.resolve(accepted)
    setPending(null)
  }

  return (
    <FeedbackContext.Provider value={{ confirm, notify }}>
      {children}

      {/* Animated Toast Popups */}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-3 z-[70] mx-auto flex max-w-md flex-col gap-2 px-4"
      >
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: -12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.97 }}
              transition={{ duration: 0.16 }}
              role={t.type === 'error' ? 'alert' : 'status'}
              className={`pointer-events-auto flex items-center justify-between gap-3 rounded-2xl border p-3.5 shadow-lg ${
                t.type === 'error'
                  ? 'border-red-300 bg-red-50 text-red-950 dark:border-red-800 dark:bg-red-950 dark:text-red-100'
                  : 'border-emerald-400 bg-emerald-50 text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-100'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {t.type === 'error' ? (
                  <AlertCircle className="h-5 w-5 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                )}
                <p className="text-sm font-semibold">{t.message}</p>
              </div>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
                aria-label="Dismiss notification"
                className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Animated Confirmation Popup */}
      <AnimatePresence>
        {pending && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-dialog-title"
            aria-describedby="confirm-dialog-desc"
            className="fixed inset-0 z-[80] flex items-end justify-center bg-black/55 p-4 sm:items-center"
          >
            <motion.div
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              transition={{ duration: 0.16 }}
              className="w-full max-w-sm rounded-2xl border border-emerald-900/15 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-start gap-3">
                <div
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                    pending.tone === 'danger'
                      ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-400'
                      : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                  }`}
                >
                  <HelpCircle className="h-6 w-6" aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="confirm-dialog-title"
                    className="text-lg font-bold text-emerald-950 dark:text-white"
                  >
                    {pending.title}
                  </h2>
                  <p
                    id="confirm-dialog-desc"
                    className="mt-1 text-base text-emerald-900/80 dark:text-slate-300"
                  >
                    {pending.message}
                  </p>
                </div>
              </div>

              <div className="mt-5 flex gap-2.5">
                <button
                  type="button"
                  onClick={() => handleDecision(false)}
                  className="min-h-12 flex-1 rounded-xl border border-emerald-900/20 bg-white px-4 text-base font-semibold text-emerald-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {pending.cancelLabel ?? 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={() => handleDecision(true)}
                  className={`min-h-12 flex-1 rounded-xl px-4 text-base font-bold text-white ${
                    pending.tone === 'danger' ? 'bg-red-700' : 'bg-emerald-800'
                  }`}
                >
                  {pending.confirmLabel ?? 'Confirm'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </FeedbackContext.Provider>
  )
}

export function useFeedback(): FeedbackContextValue {
  const ctx = useContext(FeedbackContext)
  if (!ctx) {
    return {
      confirm: async () => true,
      notify: () => {},
    }
  }
  return ctx
}

export function BusyLabel({ busy, label, busyLabel }: { busy: boolean; label: string; busyLabel: string }) {
  if (!busy) return <span>{label}</span>
  return (
    <span className="inline-flex items-center gap-2">
      <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
      <span>{busyLabel}</span>
    </span>
  )
}
