export type ProductUnit = 'eggs' | 'L'
export const EGGS_PER_TRAY = 30
export type CustomerType = 'shop' | 'restaurant'
export type MovementType = 'opening' | 'purchase' | 'delivery' | 'adjustment' | 'void'

export interface StockSummaryItem {
  id: string
  name: string
  unit: ProductUnit
  sale_price: number
  low_stock_level: number
  active: boolean
  current_qty: number
  average_cost: number
  has_movements: boolean
}

export interface Customer {
  id: string
  name: string
  type: CustomerType
  phone: string
  address: string
  opening_balance: number
  active: boolean
  created_at: string
  updated_at: string
}

export interface CustomerPrice {
  id: string
  customer_id: string
  product_id: string
  price: number
}

export interface Supplier {
  id: string
  name: string
  phone: string
  address: string
  active: boolean
  created_at: string
  updated_at: string
}

export interface PurchaseItemInput {
  product_id: string
  qty: number
  unit_cost: number
}

export interface PurchaseRecord {
  id: string
  supplier_id: string
  purchase_date: string
  notes: string
  voided: boolean
  void_reason: string | null
  created_at: string
  supplier?: { name: string } | null
  purchase_items?: Array<{
    id: string
    product_id: string
    qty: number
    unit_cost: number
    product?: { name: string; unit: ProductUnit } | null
  }>
}

export interface StockMovement {
  seq: number
  id: string
  product_id: string
  qty: number
  movement_type: MovementType
  reference_id: string | null
  reason: string
  unit_cost: number | null
  created_at: string
  product?: { name: string; unit: ProductUnit } | null
}

export function formatLkr(amount: number, decimals = 2): string {
  return (
    'Rs ' +
    Number(amount).toLocaleString('en-LK', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })
  )
}

export function formatQty(qty: number, unit: ProductUnit): string {
  if (unit === 'eggs') {
    return `${Math.trunc(qty).toLocaleString('en-LK')} eggs`
  }
  return `${Number(qty).toLocaleString('en-LK', { maximumFractionDigits: 2 })} L`
}

export function formatStockQty(qty: number, unit: ProductUnit): string {
  if (unit !== 'eggs') return formatQty(qty, unit)
  const total = Math.trunc(qty)
  const trays = Math.floor(total / EGGS_PER_TRAY)
  const loose = total % EGGS_PER_TRAY
  return `${trays} ${trays === 1 ? 'tray' : 'trays'} + ${loose} loose eggs (${total.toLocaleString('en-LK')} total)`
}

export function todayColomboDate(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

export function formatColomboDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-LK', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** Calendar date (YYYY-MM-DD) of an ISO timestamp in Asia/Colombo. */
export function colomboDateOf(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(iso))
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

export function formatColomboDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-LK', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

/** Format a date-only string (YYYY-MM-DD) as e.g. "28 Dec 2026" without timezone shifting. */
export function formatColomboDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  if (!y || !m || !d) return day
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-LK', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}
