import { getSupabaseClient } from './supabase'
import { todayColomboDate } from '../types/masterData'

const BACKUP_TABLES = [
  'profiles',
  'products',
  'product_costs',
  'customers',
  'customer_prices',
  'suppliers',
  'purchases',
  'purchase_items',
  'stock_movements',
  'deliveries',
  'delivery_items',
  'delivery_item_costs',
  'payments',
] as const

function toCsvCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  const str = typeof value === 'object' ? JSON.stringify(value) : String(value)
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

function rowsToCsv(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return ''
  const headers = Object.keys(rows[0])
  const lines = [
    headers.map(toCsvCell).join(','),
    ...rows.map((row) => headers.map((h) => toCsvCell(row[h])).join(',')),
  ]
  return lines.join('\r\n')
}

export async function exportAllTablesBackupCsv(): Promise<number> {
  const supabase = getSupabaseClient()
  const sections: string[] = []
  let totalRows = 0

  for (const table of BACKUP_TABLES) {
    const { data, error } = await supabase.from(table).select('*')
    if (error) {
      throw new Error(`Backup failed on ${table}: ${error.message}`)
    }
    const rows = (data ?? []) as Record<string, unknown>[]
    totalRows += rows.length
    sections.push(`### TABLE: ${table} (${rows.length} rows) ###`)
    sections.push(rows.length > 0 ? rowsToCsv(rows) : '(empty)')
    sections.push('')
  }

  const blob = new Blob([sections.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `SRT_Egg_Center_Backup_${todayColomboDate()}.csv`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)

  return totalRows
}
