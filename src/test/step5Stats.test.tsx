import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { StatsPage } from '../pages/owner/StatsPage'
import {
  colomboDateOffset,
  colomboMonthStart,
  fetchOwnerStats,
} from '../lib/stats'
import { todayColomboDate } from '../types/masterData'
import type { OwnerStats } from '../types/stats'

vi.mock('../lib/stats', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/stats')>()
  return { ...actual, fetchOwnerStats: vi.fn() }
})

const baseStats: OwnerStats = {
  sales: 520,
  cogs: 455,
  gross_profit: 65,
  gross_margin_pct: 12.5,
  loss_value: 70,
  collected: 100,
  total_outstanding: 420,
  stock_value: 2975,
  by_product: [
    { id: 'p1', name: 'Eggs', unit: 'eggs', qty: 13, sales: 520, cogs: 455, profit: 65, margin_pct: 12.5 },
    { id: 'p2', name: 'Coconut oil', unit: 'L', qty: 0, sales: 0, cogs: 0, profit: 0, margin_pct: 0 },
  ],
  by_customer: [
    { id: 'c1', name: 'Test Shop', sales: 520, cogs: 455, profit: 65, margin_pct: 12.5 },
  ],
  daily_trend: [{ day: '2026-12-28', sales: 520, profit: 65, collected: 100 }],
  low_stock: [{ id: 'p3', name: 'Palm oil', unit: 'L', current_qty: 0, low_stock_level: 10 }],
  overdue_shops: [
    { id: 'c2', name: 'Old Shop', balance: 300, oldest_unpaid_at: '2026-12-13T04:00:00Z', days_overdue: 15 },
    { id: 'c3', name: 'Partial Shop', balance: 150, oldest_unpaid_at: '2026-12-18T04:00:00Z', days_overdue: 10 },
    { id: 'c4', name: 'Eight Day Shop', balance: 80, oldest_unpaid_at: '2026-12-20T04:00:00Z', days_overdue: 8 },
  ],
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(fetchOwnerStats).mockResolvedValue(baseStats)
})

describe('Step 5 Owner Stats', () => {
  it('Test 1: shows period sales, COGS, profit, margin, and overdue shops from real stats', async () => {
    render(<StatsPage />)

    expect(await screen.findByText('Overdue shops')).toBeInTheDocument()

    expect(screen.getByText('Sales').parentElement).toHaveTextContent('Rs 520.00')
    expect(screen.getByText('Cost of goods').parentElement).toHaveTextContent('Rs 455.00')
    expect(screen.getByText('Gross profit').parentElement).toHaveTextContent('Rs 65.00')
    expect(screen.getByText('Gross margin').parentElement).toHaveTextContent('12.5%')
    expect(screen.getByText('Money collected').parentElement).toHaveTextContent('Rs 100.00')
    expect(screen.getByText('Total outstanding').parentElement).toHaveTextContent('Rs 420.00')
    expect(screen.getByText('Stock value').parentElement).toHaveTextContent('Rs 2,975.00')
    expect(screen.getByText('Breakage / spoilage').parentElement).toHaveTextContent('Rs 70.00')

    // Catalog products remain visible in Stats even when they have no sales.
    expect(screen.getByText('Coconut oil')).toBeInTheDocument()
    expect(screen.getByText(/Sold 0 L/)).toBeInTheDocument()
    expect(screen.getByText('Eggs')).toBeInTheDocument()
    expect(screen.getByText(/Sold 13 eggs/)).toBeInTheDocument()

    // Overdue shops show the rule, days overdue, and balance
    expect(screen.getByText(/Unpaid for more than 7 days/)).toBeInTheDocument()
    expect(screen.getByText('Old Shop')).toBeInTheDocument()
    expect(screen.getByText('15 days overdue')).toBeInTheDocument()
    expect(screen.getByText('10 days overdue')).toBeInTheDocument()
    expect(screen.getByText('8 days overdue')).toBeInTheDocument()

    // Low stock still shown
    expect(screen.getByText('Palm oil')).toBeInTheDocument()

    // First call is today's range
    const today = todayColomboDate()
    expect(fetchOwnerStats).toHaveBeenCalledWith(today, today)
  })

  it('Test 2: validates custom dates and refetches for week/month/custom presets', async () => {
    render(<StatsPage />)
    await screen.findByText('Overdue shops')
    const today = todayColomboDate()
    const older = colomboDateOffset(20)
    const newer = colomboDateOffset(10)
    const recent = colomboDateOffset(2)

    fireEvent.click(screen.getByRole('button', { name: 'custom' }))
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: newer } })
    expect(await screen.findByRole('alert')).toHaveTextContent('Start date must be on or before the end date.')

    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: recent } })
    expect(screen.getByRole('alert')).toHaveTextContent('Start date must be on or before the end date.')
    expect(fetchOwnerStats).toHaveBeenCalledTimes(1)
    expect(fetchOwnerStats).not.toHaveBeenCalledWith(recent, newer)

    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: older } })
    await waitFor(() => expect(fetchOwnerStats).toHaveBeenCalledWith(older, newer))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'week' }))
    await waitFor(() => expect(fetchOwnerStats).toHaveBeenCalledWith(colomboDateOffset(6), today))

    fireEvent.click(screen.getByRole('button', { name: 'month' }))
    await waitFor(() => expect(fetchOwnerStats).toHaveBeenCalledWith(colomboMonthStart(), today))

    fireEvent.click(screen.getByRole('button', { name: 'today' }))
    await waitFor(() => expect(fetchOwnerStats).toHaveBeenLastCalledWith(today, today))
  })

  it('Test 3: shows a real error state and retries', async () => {
    vi.mocked(fetchOwnerStats)
      .mockRejectedValueOnce(new Error('Only an active owner can view stats'))
      .mockResolvedValueOnce(baseStats)

    render(<StatsPage />)
    expect(await screen.findByText('Only an active owner can view stats')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Overdue shops')).toBeInTheDocument()
    expect(fetchOwnerStats).toHaveBeenCalledTimes(2)
  })

  it('Test 4: shows plain empty states when there is nothing to report', async () => {
    vi.mocked(fetchOwnerStats).mockResolvedValue({
      ...baseStats,
      by_product: [{ id: 'p1', name: 'Eggs', unit: 'eggs', qty: 0, sales: 0, cogs: 0, profit: 0, margin_pct: 0 }],
      by_customer: [],
      daily_trend: [],
      low_stock: [],
      overdue_shops: [],
    })

    render(<StatsPage />)
    expect(await screen.findByText('Eggs')).toBeInTheDocument()
    expect(screen.getByText(/Sold 0 eggs/)).toBeInTheDocument()
    expect(screen.getByText('No shop is more than 7 days overdue.')).toBeInTheDocument()
    expect(screen.getByText('All stock levels are healthy.')).toBeInTheDocument()
    expect(screen.queryByText('Profit by customer')).not.toBeInTheDocument()
  })
})
