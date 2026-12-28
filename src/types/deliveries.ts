export interface DeliveryCustomer {
  id: string
  name: string
  type: 'shop' | 'restaurant'
  phone: string
  address: string
}

export interface DeliveryCatalogItem {
  id: string
  name: string
  unit: 'eggs' | 'L'
  sale_price: number
  available_qty: number
}

export interface CreatedDelivery {
  id: string
  delivery_number: string
  customer_id: string
  delivered_by: string
  delivered_at: string
  total: number
  previous_balance: number
  new_balance: number
  status: 'completed' | 'voided'
}

export interface DeliveryReceiptItem {
  product_name: string
  unit: 'eggs' | 'L'
  qty: number
  unit_price: number
  line_total: number
}

export interface DeliveryReceipt {
  id: string
  delivery_number: string
  delivered_at: string
  delivered_by_name: string
  customer_name: string
  customer_phone: string
  customer_address: string
  total: number
  previous_balance: number
  new_balance: number
  status: 'completed' | 'voided'
  items: DeliveryReceiptItem[]
}

export interface DeliveryListRow {
  id: string
  delivery_number: string
  customer_id: string
  delivered_by: string
  delivered_at: string
  total: number
  previous_balance: number
  new_balance: number
  status: 'completed' | 'voided'
  void_reason: string | null
  voided_at: string | null
  voided_by_name: string | null
  customer_name: string
  driver_name: string
}
