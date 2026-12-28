export interface ProductStat {
  id: string
  name: string
  unit: 'eggs' | 'L'
  qty: number
  sales: number
  cogs: number
  profit: number
  margin_pct: number
}

export interface CustomerStat {
  id: string
  name: string
  sales: number
  cogs: number
  profit: number
  margin_pct: number
}

export interface DailyTrendPoint {
  day: string
  sales: number
  profit: number
  collected: number
}

export interface OwnerStats {
  sales: number
  cogs: number
  gross_profit: number
  gross_margin_pct: number
  loss_value: number
  collected: number
  total_outstanding: number
  stock_value: number
  by_product: ProductStat[]
  by_customer: CustomerStat[]
  daily_trend: DailyTrendPoint[]
  low_stock: Array<{
    id: string
    name: string
    unit: 'eggs' | 'L'
    current_qty: number
    low_stock_level: number
  }>
  overdue_shops: Array<{
    id: string
    name: string
    balance: number
    oldest_unpaid_at: string | null
    days_overdue: number
  }>
}
