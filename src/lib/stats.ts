import { getSupabaseClient } from './supabase'
import { todayColomboDate } from '../types/masterData'
import type { OwnerStats } from '../types/stats'

export function colomboDateOffset(daysBack: number): string {
  const today = todayColomboDate()
  const [y, m, d] = today.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d - daysBack))
  return dt.toISOString().slice(0, 10)
}

export function colomboMonthStart(): string {
  return `${todayColomboDate().slice(0, 7)}-01`
}

export async function fetchOwnerStats(startDate: string, endDate: string): Promise<OwnerStats> {
  const { data, error } = await getSupabaseClient().rpc('get_owner_stats', {
    p_start_date: startDate,
    p_end_date: endDate,
  })
  if (error) throw new Error(error.message)
  const raw = (data ?? {}) as Record<string, unknown>
  return {
    sales: Number(raw.sales ?? 0),
    cogs: Number(raw.cogs ?? 0),
    gross_profit: Number(raw.gross_profit ?? 0),
    gross_margin_pct: Number(raw.gross_margin_pct ?? 0),
    loss_value: Number(raw.loss_value ?? 0),
    collected: Number(raw.collected ?? 0),
    total_outstanding: Number(raw.total_outstanding ?? 0),
    stock_value: Number(raw.stock_value ?? 0),
    by_product: Array.isArray(raw.by_product)
      ? raw.by_product.map((p: Record<string, unknown>) => ({
          id: String(p.id),
          name: String(p.name),
          unit: p.unit as 'eggs' | 'L',
          qty: Number(p.qty ?? 0),
          sales: Number(p.sales ?? 0),
          cogs: Number(p.cogs ?? 0),
          profit: Number(p.profit ?? 0),
          margin_pct: Number(p.margin_pct ?? 0),
        }))
      : [],
    by_customer: Array.isArray(raw.by_customer)
      ? raw.by_customer.map((c: Record<string, unknown>) => ({
          id: String(c.id),
          name: String(c.name),
          sales: Number(c.sales ?? 0),
          cogs: Number(c.cogs ?? 0),
          profit: Number(c.profit ?? 0),
          margin_pct: Number(c.margin_pct ?? 0),
        }))
      : [],
    daily_trend: Array.isArray(raw.daily_trend)
      ? raw.daily_trend.map((d: Record<string, unknown>) => ({
          day: String(d.day),
          sales: Number(d.sales ?? 0),
          profit: Number(d.profit ?? 0),
          collected: Number(d.collected ?? 0),
        }))
      : [],
    low_stock: Array.isArray(raw.low_stock)
      ? raw.low_stock.map((s: Record<string, unknown>) => ({
          id: String(s.id),
          name: String(s.name),
          unit: s.unit as 'eggs' | 'L',
          current_qty: Number(s.current_qty ?? 0),
          low_stock_level: Number(s.low_stock_level ?? 0),
        }))
      : [],
    overdue_shops: Array.isArray(raw.overdue_shops)
      ? raw.overdue_shops.map((o: Record<string, unknown>) => ({
          id: String(o.id),
          name: String(o.name),
          balance: Number(o.balance ?? 0),
          oldest_unpaid_at: o.oldest_unpaid_at ? String(o.oldest_unpaid_at) : null,
          days_overdue: Number(o.days_overdue ?? 0),
        }))
      : [],
  }
}
