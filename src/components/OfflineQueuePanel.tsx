import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Clock, RefreshCw, Trash2, WifiOff } from 'lucide-react'
import { useFeedback } from '../context/FeedbackContext'
import { offlineDb, type QueuedDeliveryRow } from '../lib/offlineDb'
import {
  dismissQueuedDelivery,
  retryQueuedDelivery,
  syncQueuedDeliveries,
} from '../lib/offlineSync'
import { formatColomboDateTime, formatLkr } from '../types/masterData'

export function OfflineQueuePanel({ onSynced }: { onSynced?: () => void }) {
  const { confirm, notify } = useFeedback()
  const [rows, setRows] = useState<QueuedDeliveryRow[]>([])
  const [syncing, setSyncing] = useState(false)

  const refresh = useCallback(async () => {
    const all = await offlineDb.queuedDeliveries.orderBy('createdAt').reverse().toArray()
    setRows(all)
  }, [])

  useEffect(() => {
    void refresh()
    const onOnline = () => {
      void handleSync()
    }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh])

  async function handleSync() {
    setSyncing(true)
    try {
      const res = await syncQueuedDeliveries()
      await refresh()
      if (res.sent > 0) {
        notify('success', `Synced ${res.sent} offline ${res.sent === 1 ? 'delivery' : 'deliveries'}.`)
        onSynced?.()
      }
      if (res.attention > 0) {
        notify('error', `${res.attention} offline ${res.attention === 1 ? 'delivery needs' : 'deliveries need'} attention.`)
      }
    } finally {
      setSyncing(false)
    }
  }

  async function handleDismiss(row: QueuedDeliveryRow) {
    if (row.syncStatus !== 'sent') {
      const ok = await confirm({
        title: 'Remove unsent delivery?',
        message: `Remove ${row.tempRef} (${row.customerName}) without sending to the server?`,
        confirmLabel: 'Remove',
        tone: 'danger',
      })
      if (!ok) return
    }
    await dismissQueuedDelivery(row.id)
    await refresh()
  }

  if (rows.length === 0) return null

  return (
    <div className="space-y-2.5 rounded-2xl border border-amber-400/60 bg-amber-50/70 p-4 dark:border-amber-800 dark:bg-amber-950/30">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <WifiOff className="h-5 w-5 text-amber-700 dark:text-amber-400" aria-hidden="true" />
          <h2 className="text-base font-bold text-amber-950 dark:text-amber-100">
            Offline Queue ({rows.length})
          </h2>
        </div>
        <button
          type="button"
          disabled={syncing}
          onClick={() => void handleSync()}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-amber-400 px-3 text-sm font-bold text-emerald-950 disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{syncing ? 'Syncing...' : 'Sync now'}</span>
        </button>
      </div>

      <div className="space-y-2">
        {rows.map((r) => (
          <div
            key={r.id}
            className="rounded-xl border border-emerald-900/15 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-bold uppercase text-emerald-800 dark:text-emerald-400">
                  {r.deliveryNumber ?? r.tempRef}
                </p>
                <p className="font-bold">{r.customerName}</p>
                <p className="text-xs text-emerald-900/75 dark:text-slate-400">
                  {formatColomboDateTime(r.createdAt)} • {formatLkr(r.total)}
                </p>
              </div>
              <StatusPill status={r.syncStatus} />
            </div>

            {r.errorMessage && (
              <p className="mt-2 rounded-lg bg-red-50 p-2 text-xs font-semibold text-red-800 dark:bg-red-950 dark:text-red-200">
                {r.errorMessage}
              </p>
            )}

            <div className="mt-2 flex gap-2">
              {r.syncStatus === 'attention' && (
                <button
                  type="button"
                  onClick={() => void retryQueuedDelivery(r).then(refresh)}
                  className="inline-flex min-h-10 flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-800 px-3 text-xs font-bold text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleDismiss(r)}
                className="inline-flex min-h-10 items-center justify-center gap-1 rounded-lg border border-emerald-900/20 px-3 text-xs font-semibold dark:border-slate-700"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{r.syncStatus === 'sent' ? 'Clear' : 'Remove'}</span>
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function StatusPill({ status }: { status: QueuedDeliveryRow['syncStatus'] }) {
  if (status === 'sent') {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2 py-1 text-xs font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-300">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        Sent
      </span>
    )
  }
  if (status === 'attention') {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg bg-red-100 px-2 py-1 text-xs font-bold text-red-900 dark:bg-red-950 dark:text-red-300">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        Needs attention
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2 py-1 text-xs font-bold text-amber-900 dark:bg-amber-950 dark:text-amber-300">
      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
      Waiting to send
    </span>
  )
}
