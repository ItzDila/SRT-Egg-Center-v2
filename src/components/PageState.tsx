import { AlertCircle, Inbox, Loader2, RefreshCw } from 'lucide-react'

export function LoadingState({ message = 'Loading...' }: { message?: string }) {
  return (
    <div
      role="status"
      className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-emerald-900/15 bg-white p-8 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900"
    >
      <Loader2 className="h-8 w-8 animate-spin text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
      <p className="text-base font-medium text-emerald-950 dark:text-slate-100">{message}</p>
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
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-emerald-900/15 bg-white p-8 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
        <Inbox className="h-6 w-6" aria-hidden="true" />
      </div>
      <h2 className="text-lg font-bold text-emerald-950 dark:text-white">{title}</h2>
      <p className="max-w-xs text-base text-emerald-900/80 dark:text-slate-300">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-1 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-emerald-800 px-5 py-3 text-base font-semibold text-white transition-transform active:scale-[0.99]"
        >
          {actionLabel}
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
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-red-300 bg-red-50 p-6 text-center dark:border-red-900/60 dark:bg-red-950/50"
    >
      <AlertCircle className="h-8 w-8 text-red-700 dark:text-red-400" aria-hidden="true" />
      <h2 className="text-lg font-bold text-red-950 dark:text-red-200">{title}</h2>
      <p className="text-base text-red-900 dark:text-red-200/90">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-1 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-red-700 px-5 py-3 text-base font-semibold text-white transition-transform active:scale-[0.99]"
        >
          <RefreshCw className="h-5 w-5" aria-hidden="true" />
          <span>Try again</span>
        </button>
      )}
    </div>
  )
}
