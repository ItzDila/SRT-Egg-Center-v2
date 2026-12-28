import type { OwnerStats } from '../types/stats'
import { formatColomboDateTime } from '../types/masterData'

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  const text = String(value)
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`
  }
  return text
}

function csvRow(values: unknown[]): string {
  return values.map(csvCell).join(',')
}

function money(value: number): string {
  return Number(value).toFixed(2)
}

function percent(value: number): string {
  return Number(value).toFixed(2)
}

function quantity(value: number, unit: 'eggs' | 'L'): string {
  return unit === 'eggs' ? String(Math.trunc(value)) : String(Number(value.toFixed(2)))
}

/** Builds the owner's Stats report for the loaded period as one CSV document. */
export function buildStatsCsv(stats: OwnerStats, startDate: string, endDate: string): string {
  const lines: string[] = [
    csvRow(['SRT Egg Center - Stats Report']),
    csvRow(['Period', `${startDate} to ${endDate} (Asia/Colombo)`]),
    '',
    'Summary',
    csvRow(['Metric', 'Value']),
    csvRow(['Sales (LKR)', money(stats.sales)]),
    csvRow(['Cost of goods sold (LKR)', money(stats.cogs)]),
    csvRow(['Gross profit (LKR)', money(stats.gross_profit)]),
    csvRow(['Gross margin (%)', percent(stats.gross_margin_pct)]),
    csvRow(['Money collected (LKR)', money(stats.collected)]),
    csvRow(['Total outstanding (LKR)', money(stats.total_outstanding)]),
    csvRow(['Stock value (LKR)', money(stats.stock_value)]),
    csvRow(['Breakage / spoilage (LKR)', money(stats.loss_value)]),
  ]

  function addSection(
    title: string,
    header: string[],
    rows: unknown[][],
    emptyMessage: string
  ) {
    lines.push('', title)
    if (rows.length === 0) {
      lines.push(csvRow([emptyMessage]))
      return
    }
    lines.push(csvRow(header))
    for (const row of rows) {
      lines.push(csvRow(row))
    }
  }

  addSection(
    'Profit by product',
    ['Product', 'Unit', 'Quantity', 'Sales (LKR)', 'Cost of goods (LKR)', 'Gross profit (LKR)', 'Margin (%)'],
    stats.by_product
      .filter((p) => p.qty > 0 || p.sales > 0)
      .map((p) => [
        p.name,
        p.unit,
        quantity(p.qty, p.unit),
        money(p.sales),
        money(p.cogs),
        money(p.profit),
        percent(p.margin_pct),
      ]),
    'No sales in this period.'
  )

  addSection(
    'Profit by customer',
    ['Customer', 'Sales (LKR)', 'Cost of goods (LKR)', 'Gross profit (LKR)', 'Margin (%)'],
    stats.by_customer.map((c) => [
      c.name,
      money(c.sales),
      money(c.cogs),
      money(c.profit),
      percent(c.margin_pct),
    ]),
    'No customer sales in this period.'
  )

  addSection(
    'Daily trend',
    ['Date', 'Sales (LKR)', 'Gross profit (LKR)', 'Collected (LKR)'],
    stats.daily_trend.map((d) => [d.day, money(d.sales), money(d.profit), money(d.collected)]),
    'No daily data in this period.'
  )

  addSection(
    'Low stock',
    ['Product', 'Current quantity', 'Unit', 'Low stock level'],
    stats.low_stock.map((s) => [
      s.name,
      quantity(s.current_qty, s.unit),
      s.unit,
      quantity(s.low_stock_level, s.unit),
    ]),
    'All stock levels are healthy.'
  )

  addSection(
    'Overdue shops (more than 7 days, oldest unpaid first)',
    ['Shop', 'Outstanding balance (LKR)', 'Oldest unpaid (Asia/Colombo)', 'Days overdue'],
    stats.overdue_shops.map((o) => [
      o.name,
      money(o.balance),
      o.oldest_unpaid_at ? formatColomboDateTime(o.oldest_unpaid_at) : '',
      o.days_overdue,
    ]),
    'No shop is more than 7 days overdue.'
  )

  return `${lines.join('\r\n')}\r\n`
}

export function statsCsvFilename(startDate: string, endDate: string): string {
  return `SRT_Stats_${startDate}_to_${endDate}.csv`
}

export function downloadStatsCsv(stats: OwnerStats, startDate: string, endDate: string): string {
  const filename = statsCsvFilename(startDate, endDate)
  const blob = new Blob([buildStatsCsv(stats, startDate, endDate)], {
    type: 'text/csv;charset=utf-8;',
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  try {
    link.click()
  } finally {
    link.remove()
    URL.revokeObjectURL(url)
  }
  return filename
}
