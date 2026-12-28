import { getSupabaseClient } from './supabase'
import type {
  OutstandingCustomer,
  PaymentListRow,
  PaymentMethod,
  PaymentReceipt,
  StatementEntry,
} from '../types/collections'

export async function fetchOutstandingCustomers(): Promise<OutstandingCustomer[]> {
  const { data, error } = await getSupabaseClient().rpc('get_outstanding_customers')
  if (error) throw new Error(error.message)
  return (data ?? []).map((r: Record<string, unknown>) => ({
    id: String(r.id),
    name: String(r.name),
    type: r.type as 'shop' | 'restaurant',
    phone: String(r.phone ?? ''),
    address: String(r.address ?? ''),
    balance: Number(r.balance),
    oldest_delivery_at: r.oldest_delivery_at ? String(r.oldest_delivery_at) : null,
  }))
}

export async function createPayment(params: {
  id: string
  customerId: string
  amount: number
  method: PaymentMethod
  reference: string
  chequeDate: string | null
  note: string
}): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('create_payment', {
    p_id: params.id,
    p_customer_id: params.customerId,
    p_amount: params.amount,
    p_method: params.method,
    p_reference: params.reference,
    p_cheque_date: params.chequeDate || null,
    p_note: params.note,
  })
  if (error) throw new Error(error.message)
  const row = Array.isArray(data) ? data[0] : data
  if (!row) throw new Error('Payment was not returned by server.')
  return String(row.id)
}

export async function fetchPaymentReceipt(paymentId: string): Promise<PaymentReceipt> {
  const { data, error } = await getSupabaseClient().rpc('get_payment_receipt', {
    p_payment_id: paymentId,
  })
  if (error) throw new Error(error.message)
  const row = Array.isArray(data) ? data[0] : data
  if (!row) throw new Error('Payment receipt not found.')
  return {
    id: String(row.id),
    receipt_number: String(row.receipt_number),
    paid_at: String(row.paid_at),
    received_by_name: String(row.received_by_name),
    customer_name: String(row.customer_name),
    customer_phone: String(row.customer_phone ?? ''),
    customer_address: String(row.customer_address ?? ''),
    amount: Number(row.amount),
    method: row.method as PaymentMethod,
    reference: String(row.reference ?? ''),
    cheque_date: row.cheque_date ? String(row.cheque_date) : null,
    note: String(row.note ?? ''),
    previous_balance: Number(row.previous_balance),
    new_balance: Number(row.new_balance),
    status: row.status as 'completed' | 'voided',
  }
}

export async function fetchRecentPayments(limit = 30): Promise<PaymentListRow[]> {
  const { data, error } = await getSupabaseClient()
    .from('payments')
    .select('id, receipt_number, customer_id, amount, method, reference, cheque_date, paid_at, status, void_reason, voided_at, customer:customers(name), voider:profiles!payments_voided_by_fkey(full_name)')
    .order('paid_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error(error.message)
  return (data ?? []).map((row) => {
    const cust = Array.isArray(row.customer) ? row.customer[0] : row.customer
    const voider = Array.isArray(row.voider) ? row.voider[0] : row.voider
    return {
      id: String(row.id),
      receipt_number: String(row.receipt_number),
      customer_id: String(row.customer_id),
      customer_name: cust?.name ?? 'Shop',
      amount: Number(row.amount),
      method: row.method as PaymentMethod,
      reference: String(row.reference ?? ''),
      cheque_date: row.cheque_date ? String(row.cheque_date) : null,
      paid_at: String(row.paid_at),
      status: row.status as 'completed' | 'voided',
      void_reason: row.void_reason ? String(row.void_reason) : null,
      voided_at: row.voided_at ? String(row.voided_at) : null,
      voided_by_name: voider?.full_name ? String(voider.full_name) : null,
    }
  })
}

export async function voidPayment(paymentId: string, reason: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('void_payment', {
    p_payment_id: paymentId,
    p_reason: reason,
  })
  if (error) throw new Error(error.message)
}

export async function fetchCustomerStatement(customerId: string): Promise<StatementEntry[]> {
  const { data, error } = await getSupabaseClient().rpc('get_customer_statement', {
    p_customer_id: customerId,
  })
  if (error) throw new Error(error.message)
  return (data ?? []).map((r: Record<string, unknown>) => ({
    entry_id: String(r.entry_id),
    entry_type: r.entry_type as 'delivery' | 'payment',
    ref_number: String(r.ref_number),
    entry_at: String(r.entry_at),
    description: String(r.description),
    debit: Number(r.debit),
    credit: Number(r.credit),
    running_balance: Number(r.running_balance),
    status: r.status as 'completed' | 'voided',
  }))
}
