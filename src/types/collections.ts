export type PaymentMethod = 'cash' | 'bank' | 'cheque'

export interface OutstandingCustomer {
  id: string
  name: string
  type: 'shop' | 'restaurant'
  phone: string
  address: string
  balance: number
  oldest_delivery_at: string | null
}

export interface PaymentReceipt {
  id: string
  receipt_number: string
  paid_at: string
  received_by_name: string
  customer_name: string
  customer_phone: string
  customer_address: string
  amount: number
  method: PaymentMethod
  reference: string
  cheque_date: string | null
  note: string
  previous_balance: number
  new_balance: number
  status: 'completed' | 'voided'
}

export interface PaymentListRow {
  id: string
  receipt_number: string
  customer_id: string
  customer_name: string
  amount: number
  method: PaymentMethod
  reference: string
  cheque_date: string | null
  paid_at: string
  status: 'completed' | 'voided'
  void_reason: string | null
  voided_at: string | null
  voided_by_name: string | null
}

export interface StatementEntry {
  entry_id: string
  entry_type: 'delivery' | 'payment'
  ref_number: string
  entry_at: string
  description: string
  debit: number
  credit: number
  running_balance: number
  status: 'completed' | 'voided'
}
