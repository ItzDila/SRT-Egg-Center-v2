// All data logic lives here. Swap load/save for Supabase later.
export type Product = { name: string; unit: string; price: number; stock: number }
export type Entry = { at: number; shop?: number; qty?: number[]; total?: number; paid?: number; text: string; void?: boolean }
export type DB = { products: Product[]; shops: string[]; log: Entry[] }

const KEY = 'eggOilApp'
export const fresh = (): DB => ({
  products: [
    { name: 'Eggs', unit: 'eggs', price: 40, stock: 1000 },
    { name: 'Coconut oil', unit: 'L', price: 900, stock: 50 },
    { name: 'Palm oil', unit: 'L', price: 700, stock: 50 },
  ],
  shops: ['Sample Restaurant A', 'Sample Restaurant B', 'Sample Shop C'],
  log: [],
})
export const load = (): DB => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? fresh() } catch { return fresh() }
}
export const save = (db: DB) => localStorage.setItem(KEY, JSON.stringify(db))
export const owed = (db: DB, shop: number) =>
  Math.round(db.log.filter(e => !e.void && e.shop === shop).reduce((a, e) => a + (e.total ?? 0) - (e.paid ?? 0), 0) * 100) / 100
export const rs = (n: number) => 'Rs ' + n.toLocaleString('en-LK', { maximumFractionDigits: 2 })
