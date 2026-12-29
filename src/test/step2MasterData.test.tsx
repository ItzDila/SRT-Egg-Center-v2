import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { ThemeProvider, ThemeToggleButton } from '../context/ThemeContext'
import * as masterData from '../lib/masterData'
import { CustomersPage } from '../pages/owner/CustomersPage'
import { StockPage } from '../pages/owner/StockPage'

describe('Step 2 UI & Theme', () => {
  it('toggles dark mode class on documentElement and persists to localStorage', () => {
    localStorage.removeItem('srt-theme')
    document.documentElement.classList.remove('dark')

    render(
      <ThemeProvider>
        <ThemeToggleButton />
      </ThemeProvider>
    )

    const btn = screen.getByRole('button', { name: 'Switch to dark mode' })
    fireEvent.click(btn)

    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(localStorage.getItem('srt-theme')).toBe('dark')
    expect(screen.getByRole('button', { name: 'Switch to light mode' })).toBeInTheDocument()
  })

  it('renders StockPage with DB-computed stock totals, average cost, and low-stock warning', async () => {
    vi.spyOn(masterData, 'fetchStockSummary').mockResolvedValue([
      {
        id: 'p1',
        name: 'Eggs',
        unit: 'eggs',
        sale_price: 40,
        low_stock_level: 200,
        active: true,
        current_qty: 200,
        average_cost: 35,
        has_movements: true,
      },
      {
        id: 'p2',
        name: 'Coconut oil',
        unit: 'L',
        sale_price: 900,
        low_stock_level: 10,
        active: true,
        current_qty: 50,
        average_cost: 750,
        has_movements: false,
      },
      {
        id: 'p3',
        name: 'Palm Oil',
        unit: 'L',
        sale_price: 0,
        low_stock_level: 0,
        active: true,
        current_qty: 0,
        average_cost: 0,
        has_movements: false,
      },
    ])
    vi.spyOn(masterData, 'fetchSuppliers').mockResolvedValue([])
    vi.spyOn(masterData, 'fetchRecentPurchases').mockResolvedValue([])
    vi.spyOn(masterData, 'fetchStockMovements').mockResolvedValue([])

    render(<StockPage />)

    await waitFor(() => {
      expect(screen.getByText('6 trays + 20 loose eggs (200 total)')).toBeInTheDocument()
    })
    expect(screen.getByText('Rs 35.00')).toBeInTheDocument()
    expect(screen.getAllByText('Low').length).toBeGreaterThan(0)
    expect(screen.getByRole('heading', { name: 'Coconut oil' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Palm Oil' })).toBeInTheDocument()
    expect(screen.getAllByText('0 L').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Opening set' })).toBeDisabled()
  })

  it('filters customers by search query on CustomersPage', async () => {
    vi.spyOn(masterData, 'fetchCustomers').mockResolvedValue([
      {
        id: 'c1',
        name: 'Lanka Bakers',
        type: 'restaurant',
        phone: '0771112222',
        address: 'Kandy Rd',
        opening_balance: 1500,
        active: true,
        created_at: '2026-12-28T00:00:00Z',
        updated_at: '2026-12-28T00:00:00Z',
      },
      {
        id: 'c2',
        name: 'Saman Stores',
        type: 'shop',
        phone: '0773334444',
        address: 'Main St',
        opening_balance: 0,
        active: true,
        created_at: '2026-12-28T00:00:00Z',
        updated_at: '2026-12-28T00:00:00Z',
      },
    ])
    vi.spyOn(masterData, 'fetchStockSummary').mockResolvedValue([])

    render(
      <MemoryRouter>
        <CustomersPage />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('Lanka Bakers')).toBeInTheDocument()
    })
    expect(screen.getByText('Saman Stores')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Search customers'), { target: { value: 'Lanka' } })
    expect(screen.getByText('Lanka Bakers')).toBeInTheDocument()
    expect(screen.queryByText('Saman Stores')).not.toBeInTheDocument()
  })
})
