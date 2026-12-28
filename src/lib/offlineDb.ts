import Dexie, { type EntityTable } from 'dexie'
import type { DeliveryCatalogItem, DeliveryCustomer } from '../types/deliveries'

export interface CachedCustomerRow extends DeliveryCustomer {
  balance: number
  updatedAt: string
}

export interface CachedCatalogRow extends DeliveryCatalogItem {
  key: string // `${customerId}:${id}`
  customerId: string
  updatedAt: string
}

export type OfflineSyncStatus = 'waiting' | 'sent' | 'attention'

export interface QueuedDeliveryItem {
  product_id: string
  product_name: string
  unit: 'eggs' | 'L'
  qty: number
  unit_price: number
  line_total: number
}

export interface QueuedDeliveryRow {
  id: string // client-generated UUID
  customerId: string
  customerName: string
  customerPhone: string
  customerAddress: string
  driverName: string
  items: QueuedDeliveryItem[]
  total: number
  previousBalance: number
  newBalance: number
  tempRef: string // e.g. PENDING-A1B2
  createdAt: string
  syncStatus: OfflineSyncStatus
  errorMessage: string | null
  deliveryNumber: string | null
}

class SrtEggOfflineDB extends Dexie {
  cachedCustomers!: EntityTable<CachedCustomerRow, 'id'>
  cachedCatalog!: EntityTable<CachedCatalogRow, 'key'>
  queuedDeliveries!: EntityTable<QueuedDeliveryRow, 'id'>

  constructor() {
    super('SrtEggOfflineDB')
    this.version(1).stores({
      cachedCustomers: 'id, name',
      cachedCatalog: 'key, customerId',
      queuedDeliveries: 'id, syncStatus, createdAt',
    })
  }
}

export const offlineDb = new SrtEggOfflineDB()

export async function cacheCustomersList(
  customers: DeliveryCustomer[],
  balances?: Record<string, number>
): Promise<void> {
  const now = new Date().toISOString()
  const existing = await offlineDb.cachedCustomers.toArray()
  const existingBal = new Map(existing.map((c) => [c.id, c.balance]))
  await offlineDb.cachedCustomers.bulkPut(
    customers.map((c) => ({
      ...c,
      balance: balances?.[c.id] ?? existingBal.get(c.id) ?? 0,
      updatedAt: now,
    }))
  )
}

export async function cacheCustomerBalance(customerId: string, balance: number): Promise<void> {
  await offlineDb.cachedCustomers.update(customerId, { balance, updatedAt: new Date().toISOString() })
}

export async function cacheCustomerCatalog(
  customerId: string,
  items: DeliveryCatalogItem[]
): Promise<void> {
  const now = new Date().toISOString()
  await offlineDb.cachedCatalog.bulkPut(
    items.map((it) => ({
      ...it,
      key: `${customerId}:${it.id}`,
      customerId,
      updatedAt: now,
    }))
  )
}

export async function getCachedCustomers(): Promise<CachedCustomerRow[]> {
  return offlineDb.cachedCustomers.orderBy('name').toArray()
}

export async function getCachedCatalog(customerId: string): Promise<CachedCatalogRow[]> {
  return offlineDb.cachedCatalog.where('customerId').equals(customerId).toArray()
}

export async function getPendingQueueCount(): Promise<number> {
  return offlineDb.queuedDeliveries.where('syncStatus').anyOf(['waiting', 'attention']).count()
}
