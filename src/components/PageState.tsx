import { AlertCircle, Inbox, Loader2, RefreshCw } from 'lucide-react'
import { translate, useLanguage } from '../context/LanguageContext'

export function LoadingState({ message = 'Loading...' }: { message?: string }) {
  const { language } = useLanguage()
  return (
    <div
      role="status"
      className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-brand-900/15 bg-white p-8 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900"
    >
      <Loader2 className="h-8 w-8 animate-spin text-brand-700 dark:text-brand-400" aria-hidden="true" />
      <p className="text-base font-medium text-brand-950 dark:text-slate-100">{translate(message, language)}</p>
    </div>
  )
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string
  description: string
  actionLabel?: string
  onAction?: () => void
}) {
  const { language } = useLanguage()
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-brand-900/15 bg-white p-8 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-800 dark:bg-brand-950 dark:text-brand-300">
        <Inbox className="h-6 w-6" aria-hidden="true" />
      </div>
      <h2 className="text-lg font-bold text-brand-950 dark:text-white">{translate(title, language)}</h2>
      <p className="max-w-xs text-base text-brand-900/80 dark:text-slate-300">{translate(description, language)}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-1 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-emerald-800 px-5 py-3 text-base font-semibold text-white transition-transform active:scale-[0.99]"
        >
          {translate(actionLabel, language)}
        </button>
      )}
    </div>
  )
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
}: {
  title?: string
  message: string
  onRetry?: () => void
}) {
  const { language } = useLanguage()
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-red-300 bg-red-50 p-6 text-center dark:border-red-900/60 dark:bg-red-950/50"
    >
      <AlertCircle className="h-8 w-8 text-red-700 dark:text-red-400" aria-hidden="true" />
      <h2 className="text-lg font-bold text-red-950 dark:text-red-200">{translate(title, language)}</h2>
      <p className="text-base text-red-900 dark:text-red-200/90">{translate(message, language)}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-1 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-red-700 px-5 py-3 text-base font-semibold text-white transition-transform active:scale-[0.99]"
        >
          <RefreshCw className="h-5 w-5" aria-hidden="true" />
          <span>{translate('Try again', language)}</span>
        </button>
      )}
    </div>
  )
}
