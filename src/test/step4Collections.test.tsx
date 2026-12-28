import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CollectPaymentModal } from '../components/CollectPaymentModal'
import * as collectionsApi from '../lib/collections'
import { buildPaymentReceiptPdf } from '../lib/collectionPdf'
import type { OutstandingCustomer, PaymentReceipt } from '../types/collections'

describe('Step 4 Collections & Payment PDF', () => {
  it('generates an A5 portrait Payment Receipt PDF', () => {
    const receipt: PaymentReceipt = {
      id: 'pay-1',
      receipt_number: 'SRT-R-000001',
      paid_at: '2026-12-28T07:00:00Z',
      received_by_name: 'Ranil',
      customer_name: 'Lanka Bakers',
      customer_phone: '0771234567',
      customer_address: 'Kandy Road',
      amount: 400,
      method: 'cheque',
      reference: '458210',
      cheque_date: '2026-12-30',
      note: '',
      previous_balance: 1000,
      new_balance: 600,
      status: 'completed',
    }

    const doc = buildPaymentReceiptPdf(receipt)
    expect(doc.output('datauristring')).toContain('data:application/pdf')
    expect(doc.internal.pageSize.getWidth()).toBeCloseTo(148, 0)
    expect(doc.internal.pageSize.getHeight()).toBeCloseTo(210, 0)
  })

  it('refuses overpayment, requires cheque number, and records part payment', async () => {
    const customer: OutstandingCustomer = {
      id: 'c1',
      name: 'Lanka Bakers',
      type: 'restaurant',
      phone: '0771234567',
      address: 'Kandy Road',
      balance: 1000,
      oldest_delivery_at: '2026-12-28T06:00:00Z',
    }

    const createSpy = vi.spyOn(collectionsApi, 'createPayment').mockResolvedValue('pay-1')
    vi.spyOn(collectionsApi, 'fetchPaymentReceipt').mockResolvedValue({
      id: 'pay-1',
      receipt_number: 'SRT-R-000001',
      paid_at: '2026-12-28T07:00:00Z',
      received_by_name: 'Ranil',
      customer_name: 'Lanka Bakers',
      customer_phone: '0771234567',
      customer_address: 'Kandy Road',
      amount: 400,
      method: 'cash',
      reference: '',
      cheque_date: null,
      note: '',
      previous_balance: 1000,
      new_balance: 600,
      status: 'completed',
    })

    render(<CollectPaymentModal customer={customer} onClose={vi.fn()} />)

    const amountInput = screen.getByLabelText('Amount received (LKR)')
    fireEvent.change(amountInput, { target: { value: '1200' } })
    fireEvent.click(screen.getByRole('button', { name: 'Review payment' }))
    expect(screen.getByRole('alert')).toHaveTextContent('cannot be more than the balance due')

    // Cheque without number is refused
    fireEvent.change(amountInput, { target: { value: '400' } })
    fireEvent.click(screen.getByRole('button', { name: 'cheque' }))
    fireEvent.click(screen.getByRole('button', { name: 'Review payment' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the cheque number')

    // Cash part payment succeeds
    fireEvent.click(screen.getByRole('button', { name: 'cash' }))
    fireEvent.click(screen.getByRole('button', { name: 'Review payment' }))
    expect(screen.getByText('Rs 600.00')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Confirm & save payment/i }))
    await waitFor(() => expect(screen.getByText('SRT-R-000001')).toBeInTheDocument())
    expect(createSpy).toHaveBeenCalledTimes(1)
  })
})
