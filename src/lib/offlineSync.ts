import { createDelivery } from './deliveries'
import { offlineDb, type QueuedDeliveryRow } from './offlineDb'

let syncing = false

export interface SyncResult {
  sent: number
  attention: number
}

function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true
  const msg = err instanceof Error ? err.message.toLowerCase() : ''
  return msg.includes('failed to fetch') || msg.includes('network') || msg.includes('load failed')
}

export async function syncQueuedDeliveries(): Promise<SyncResult> {
  if (syncing) return { sent: 0, attention: 0 }
  if (typeof navigator !== 'undefined' && !navigator.onLine) return { sent: 0, attention: 0 }

  syncing = true
  let sent = 0
  let attention = 0

  try {
    const waiting = await offlineDb.queuedDeliveries
      .where('syncStatus')
      .equals('waiting')
      .sortBy('createdAt')

    for (const row of waiting) {
      try {
        const created = await createDelivery({
          id: row.id,
          customerId: row.customerId,
          items: row.items.map((it) => ({ product_id: it.product_id, qty: it.qty })),
        })
        await offlineDb.queuedDeliveries.update(row.id, {
          syncStatus: 'sent',
          deliveryNumber: created.delivery_number,
          errorMessage: null,
        })
        sent++
      } catch (err) {
        if (isNetworkError(err)) {
          // Stop and retry next time online
          break
        }
        const msg = err instanceof Error ? err.message : 'Server refused this delivery.'
        await offlineDb.queuedDeliveries.update(row.id, {
          syncStatus: 'attention',
          errorMessage: msg,
        })
        attention++
      }
    }
  } finally {
    syncing = false
  }

  return { sent, attention }
}

export async function retryQueuedDelivery(row: QueuedDeliveryRow): Promise<void> {
  await offlineDb.queuedDeliveries.update(row.id, {
    syncStatus: 'waiting',
    errorMessage: null,
  })
  await syncQueuedDeliveries()
}

export async function dismissQueuedDelivery(id: string): Promise<void> {
  await offlineDb.queuedDeliveries.delete(id)
}
