import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StatsPage } from '../pages/owner/StatsPage'
import { colomboDateOffset, fetchOwnerStats } from '../lib/stats'
import { buildStatsCsv, downloadStatsCsv, statsCsvFilename } from '../lib/statsCsv'
import { formatColomboDateTime, todayColomboDate } from '../types/masterData'
import type { OwnerStats } from '../types/stats'

vi.mock('../lib/stats', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/stats')>()
  return { ...actual, fetchOwnerStats: vi.fn() }
})

const stats: OwnerStats = {
  sales: 1234.5,
  cogs: 1000,
  gross_profit: 234.5,
  gross_margin_pct: 18.995,
  loss_value: 12.5,
  collected: 500,
  total_outstanding: 800,
  stock_value: 2500.25,
  by_product: [
    { id: 'p1', name: 'Eggs', unit: 'eggs', qty: 13, sales: 520, cogs: 455, profit: 65, margin_pct: 12.5 },
    {
      id: 'p2',
      name: 'Coconut, "Premium" oil',
      unit: 'L',
      qty: 2.346,
      sales: 100.5,
      cogs: 80,
      profit: 20.5,
      margin_pct: 20.398,
    },
    { id: 'p3', name: 'Palm oil', unit: 'L', qty: 0, sales: 0, cogs: 0, profit: 0, margin_pct: 0 },
  ],
  by_customer: [
    { id: 'c1', name: 'Lanka, "Bakers"', sales: 620.5, cogs: 535, profit: 85.5, margin_pct: 13.779 },
  ],
  daily_trend: [
    { day: '2026-12-27', sales: 700, profit: 120.25, collected: 200 },
    { day: '2026-12-28', sales: 534.5, profit: 114.25, collected: 300 },
  ],
  low_stock: [
    { id: 'p1', name: 'Eggs', unit: 'eggs', current_qty: 4, low_stock_level: 10 },
    { id: 'p3', name: 'Palm oil', unit: 'L', current_qty: 1.236, low_stock_level: 5 },
  ],
  overdue_shops: [
    {
      id: 'c2',
      name: 'Shop, "A"',
      balance: 300,
      oldest_unpaid_at: '2026-12-13T04:00:00Z',
      days_overdue: 15,
    },
  ],
}

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Step 5 Stats CSV export', () => {
  it('includes the period, summary, every breakdown, and escapes commas and quotes', () => {
    const csv = buildStatsCsv(stats, '2026-12-01', '2026-12-31')
    const lines = csv.split('\r\n')

    expect(lines[0]).toBe('SRT Egg Center - Stats Report')
    expect(lines[1]).toBe('Period,2026-12-01 to 2026-12-31 (Asia/Colombo)')
    expect(csv).toContain('Sales (LKR),1234.50')
    expect(csv).toContain('Cost of goods sold (LKR),1000.00')
    expect(csv).toContain('Gross profit (LKR),234.50')
    expect(csv).toContain('Gross margin (%),19.00')
    expect(csv).toContain('Money collected (LKR),500.00')
    expect(csv).toContain('Total outstanding (LKR),800.00')
    expect(csv).toContain('Stock value (LKR),2500.25')
    expect(csv).toContain('Breakage / spoilage (LKR),12.50')

    // Sold products only; eggs are whole and litres use 2 decimals.
    expect(csv).toContain('Eggs,eggs,13,520.00,455.00,65.00,12.50')
    expect(csv).toContain('"Coconut, ""Premium"" oil",L,2.35,100.50,80.00,20.50,20.40')
    expect(csv).not.toContain('Palm oil,L,0,0.00')

    expect(csv).toContain('"Lanka, ""Bakers""",620.50,535.00,85.50,13.78')
    expect(csv).toContain('2026-12-27,700.00,120.25,200.00')
    expect(csv).toContain('Eggs,4,eggs,10')
    expect(csv).toContain('Palm oil,1.24,L,5')

    const overdueRow = `"Shop, ""A""",300.00,"${formatColomboDateTime('2026-12-13T04:00:00Z')}",15`
    expect(csv).toContain(overdueRow)
    expect(csv.endsWith('\r\n')).toBe(true)
  })

  it('writes plain empty-section messages and trims the file name', () => {
    const empty = buildStatsCsv(
      {
        ...stats,
        by_product: [],
        by_customer: [],
        daily_trend: [],
        low_stock: [],
        overdue_shops: [],
      },
      '2026-12-28',
      '2026-12-28'
    )

    expect(empty).toContain('No sales in this period.')
    expect(empty).toContain('No customer sales in this period.')
    expect(empty).toContain('No daily data in this period.')
    expect(empty).toContain('All stock levels are healthy.')
    expect(empty).toContain('No shop is more than 7 days overdue.')
    expect(statsCsvFilename('2026-12-28', '2026-12-31')).toBe(
      'SRT_Stats_2026-12-28_to_2026-12-31.csv'
    )
  })

  it('revokes the download URL even if the browser blocks the click', () => {
    const revokeObjectURL = vi.fn()
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn(() => 'blob:stats'),
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectURL,
    })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
      throw new Error('Download blocked')
    })

    expect(() => downloadStatsCsv(stats, '2026-12-28', '2026-12-28')).toThrow('Download blocked')
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:stats')
  })

  it('downloads the currently loaded period from the Stats page and disables it otherwise', async () => {
    const today = todayColomboDate()
    const older = colomboDateOffset(5)
    let resolveFirst!: (value: OwnerStats) => void
    vi.mocked(fetchOwnerStats)
      .mockImplementationOnce(
        () =>
          new Promise<OwnerStats>((resolve) => {
            resolveFirst = resolve
          })
      )
      .mockResolvedValue(stats)

    const createObjectURL = vi.fn((_blob: Blob) => 'blob:stats')
    const revokeObjectURL = vi.fn()
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectURL,
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectURL,
    })
    let clicked: HTMLAnchorElement | null = null
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked = this
    })

    render(<StatsPage />)
    const downloadButton = screen.getByRole('button', { name: 'Download CSV' })
    expect(downloadButton).toBeDisabled()

    await act(async () => {
      resolveFirst(stats)
    })
    await screen.findByText('Overdue shops')
    expect(downloadButton).toBeEnabled()

    fireEvent.click(downloadButton)
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    const firstBlob = createObjectURL.mock.calls[0]?.[0]
    if (!firstBlob) throw new Error('stats CSV blob was not created')
    const firstCsv = await firstBlob.text()
    expect(firstCsv).toContain(`Period,${today} to ${today} (Asia/Colombo)`)
    expect(firstCsv).toContain('Sales (LKR),1234.50')
    expect(firstCsv).toContain('Overdue shops (more than 7 days, oldest unpaid first)')
    expect((clicked as HTMLAnchorElement | null)?.download).toBe(`SRT_Stats_${today}_to_${today}.csv`)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:stats')

    // An invalid range hides the old report and disables export until new stats load.
    fireEvent.click(screen.getByRole('button', { name: 'custom' }))
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: older } })
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Start date must be on or before the end date.'
    )
    expect(downloadButton).toBeDisabled()
    fireEvent.click(downloadButton)
    expect(createObjectURL).toHaveBeenCalledTimes(1)

    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: older } })
    await waitFor(() => expect(fetchOwnerStats).toHaveBeenLastCalledWith(older, older))
    await waitFor(() => expect(downloadButton).toBeEnabled())
    fireEvent.click(downloadButton)

    expect(createObjectURL).toHaveBeenCalledTimes(2)
    const secondBlob = createObjectURL.mock.calls[1]?.[0]
    if (!secondBlob) throw new Error('second stats CSV blob was not created')
    expect(await secondBlob.text()).toContain(`Period,${older} to ${older} (Asia/Colombo)`)
    expect((clicked as HTMLAnchorElement | null)?.download).toBe(`SRT_Stats_${older}_to_${older}.csv`)
  })

  it('keeps Download CSV disabled when stats fail to load', async () => {
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:stats')
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectURL,
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn(),
    })
    vi.mocked(fetchOwnerStats).mockRejectedValue(new Error('Only an active owner can view stats'))

    render(<StatsPage />)
    expect(await screen.findByText('Only an active owner can view stats')).toBeInTheDocument()
    const downloadButton = screen.getByRole('button', { name: 'Download CSV' })
    expect(downloadButton).toBeDisabled()
    fireEvent.click(downloadButton)
    expect(createObjectURL).not.toHaveBeenCalled()
  })
})
