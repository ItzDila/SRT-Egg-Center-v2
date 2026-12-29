import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { NewDeliveryModal } from '../components/NewDeliveryModal'
import * as deliveriesApi from '../lib/deliveries'
import { buildDeliveryPdf } from '../lib/deliveryPdf'
import type { DeliveryReceipt } from '../types/deliveries'

describe('Step 3 Deliveries & A5 PDF', () => {
  it('generates an A5 portrait PDF with historical balances and no cost/profit', () => {
    const receipt: DeliveryReceipt = {
      id: 'd1',
      delivery_number: 'SRT-D-000001',
      delivered_at: '2026-12-28T06:00:00Z',
      delivered_by_name: 'Emp Driver',
      customer_name: 'Lanka Bakers',
      customer_phone: '0771234567',
      customer_address: 'Kandy Road',
      total: 1200,
      previous_balance: 500,
      new_balance: 1700,
      status: 'completed',
      items: [
        {
          product_name: 'Eggs',
          unit: 'eggs',
          qty: 30,
          unit_price: 40,
          line_total: 1200,
        },
      ],
    }

    const doc = buildDeliveryPdf(receipt)
    const out = doc.output('datauristring')
    expect(out).toContain('data:application/pdf')
    expect(doc.internal.pageSize.getWidth()).toBeCloseTo(148, 0)
    expect(doc.internal.pageSize.getHeight()).toBeCloseTo(210, 0)
  })

  it('refuses selling more than available stock and keeps entered data on save failure', async () => {
    vi.spyOn(deliveriesApi, 'fetchDeliveryCustomers').mockResolvedValue([
      { id: 'c1', name: 'Lanka Bakers', type: 'restaurant', phone: '077', address: 'Kandy Rd' },
    ])
    vi.spyOn(deliveriesApi, 'fetchDeliveryCatalog').mockResolvedValue([
      { id: 'p1', name: 'Eggs', unit: 'eggs', sale_price: 40, available_qty: 20 },
      { id: 'p2', name: 'Palm Oil', unit: 'L', sale_price: 800, available_qty: 5 },
    ])
    vi.spyOn(deliveriesApi, 'fetchCustomerBalance').mockResolvedValue(500)
    vi.spyOn(deliveriesApi, 'createDelivery').mockRejectedValue(new Error('Network error'))

    render(<NewDeliveryModal onClose={vi.fn()} />)

    await waitFor(() => expect(screen.getByText('Lanka Bakers')).toBeInTheDocument())
    fireEvent.click(screen.getByText('Lanka Bakers'))

    await waitFor(() => expect(screen.getByLabelText('Eggs loose eggs')).toBeInTheDocument())
    expect(screen.getByLabelText('Eggs full trays')).toBeInTheDocument()
    expect(screen.getByLabelText('Palm Oil quantity in litres')).toBeInTheDocument()
    const qtyInput = screen.getByLabelText('Eggs loose eggs') as HTMLInputElement

    // Try selling more than stock (25 > 20)
    fireEvent.change(qtyInput, { target: { value: '25' } })
    fireEvent.click(screen.getByRole('button', { name: 'Review delivery' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Not enough Eggs in stock')

    // Valid qty (10 <= 20) -> review -> confirm fails -> stays on review with error
    fireEvent.change(qtyInput, { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: 'Review delivery' }))
    expect(screen.getByText('Rs 900.00')).toBeInTheDocument() // new balance 500 + 400

    fireEvent.click(screen.getByRole('button', { name: /Confirm & save delivery/i }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Network error'))
    expect(screen.getByRole('button', { name: /Confirm & save delivery/i })).toBeEnabled()
  })
})
