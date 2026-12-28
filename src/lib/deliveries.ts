import { getSupabaseClient } from './supabase'
import type {
  CreatedDelivery,
  DeliveryCatalogItem,
  DeliveryCustomer,
  DeliveryListRow,
  DeliveryReceipt,
} from '../types/deliveries'

export async function fetchDeliveryCustomers(): Promise<DeliveryCustomer[]> {
  const { data, error } = await getSupabaseClient().rpc('get_delivery_customers')
  if (error) throw new Error(error.message)
  return (data ?? []) as DeliveryCustomer[]
}

export async function fetchDeliveryCatalog(customerId: string): Promise<DeliveryCatalogItem[]> {
  const { data, error } = await getSupabaseClient().rpc('get_delivery_catalog', {
    p_customer_id: customerId,
  })
  if (error) throw new Error(error.message)
  return (data ?? []).map((row: Record<string, unknown>) => ({
    id: String(row.id),
    name: String(row.name),
    unit: row.unit as 'eggs' | 'L',
    sale_price: Number(row.sale_price),
    available_qty: Number(row.available_qty),
  }))
}

export async function fetchCustomerBalance(customerId: string): Promise<number> {
  const { data, error } = await getSupabaseClient().rpc('get_customer_balance', {
    p_customer_id: customerId,
  })
  if (error) throw new Error(error.message)
  return Number(data ?? 0)
}

export async function createDelivery(params: {
  id: string
  customerId: string
  items: Array<{ product_id: string; qty: number }>
}): Promise<CreatedDelivery> {
  const { data, error } = await getSupabaseClient().rpc('create_delivery', {
    p_id: params.id,
    p_customer_id: params.customerId,
    p_items: params.items,
  })
  if (error) throw new Error(error.message)
  const row = Array.isArray(data) ? data[0] : data
  if (!row) throw new Error('Delivery was not returned by the server.')
  return {
    id: String(row.id),
    delivery_number: String(row.delivery_number),
    customer_id: String(row.customer_id),
    delivered_by: String(row.delivered_by),
    delivered_at: String(row.delivered_at),
    total: Number(row.total),
    previous_balance: Number(row.previous_balance),
    new_balance: Number(row.new_balance),
    status: row.status as 'completed' | 'voided',
  }
}

export async function fetchDeliveryReceipt(deliveryId: string): Promise<DeliveryReceipt> {
  const { data, error } = await getSupabaseClient().rpc('get_delivery_receipt', {
    p_delivery_id: deliveryId,
  })
  if (error) throw new Error(error.message)
  const row = Array.isArray(data) ? data[0] : data
  if (!row) throw new Error('Delivery receipt not found.')
  return {
    id: String(row.id),
    delivery_number: String(row.delivery_number),
    delivered_at: String(row.delivered_at),
    delivered_by_name: String(row.delivered_by_name),
    customer_name: String(row.customer_name),
    customer_phone: String(row.customer_phone ?? ''),
    customer_address: String(row.customer_address ?? ''),
    total: Number(row.total),
    previous_balance: Number(row.previous_balance),
    new_balance: Number(row.new_balance),
    status: row.status as 'completed' | 'voided',
    items: (row.items ?? []).map((it: Record<string, unknown>) => ({
      product_name: String(it.product_name),
      unit: it.unit as 'eggs' | 'L',
      qty: Number(it.qty),
      unit_price: Number(it.unit_price),
      line_total: Number(it.line_total),
    })),
  }
}

export async function fetchDeliveriesList(limit = 50): Promise<DeliveryListRow[]> {
  const { data, error } = await getSupabaseClient()
    .from('deliveries')
    .select(
      'id, delivery_number, customer_id, delivered_by, delivered_at, total, previous_balance, new_balance, status, void_reason, voided_at, customer:customers(name), driver:profiles!deliveries_delivered_by_fkey(full_name), voider:profiles!deliveries_voided_by_fkey(full_name)'
    )
    .order('delivered_at', { ascending: false })
    .limit(limit)

  if (error) throw new Error(error.message)
  return (data ?? []).map((row) => {
    const cust = Array.isArray(row.customer) ? row.customer[0] : row.customer
    const drv = Array.isArray(row.driver) ? row.driver[0] : row.driver
    const voider = Array.isArray(row.voider) ? row.voider[0] : row.voider
    return {
      id: String(row.id),
      delivery_number: String(row.delivery_number),
      customer_id: String(row.customer_id),
      delivered_by: String(row.delivered_by),
      delivered_at: String(row.delivered_at),
      total: Number(row.total),
      previous_balance: Number(row.previous_balance),
      new_balance: Number(row.new_balance),
      status: row.status as 'completed' | 'voided',
      void_reason: row.void_reason ? String(row.void_reason) : null,
      voided_at: row.voided_at ? String(row.voided_at) : null,
      voided_by_name: voider?.full_name ? String(voider.full_name) : null,
      customer_name: cust?.name ?? 'Shop',
      driver_name: drv?.full_name ?? 'Staff',
    }
  })
}

export async function voidDelivery(deliveryId: string, reason: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('void_delivery', {
    p_delivery_id: deliveryId,
    p_reason: reason,
  })
  if (error) throw new Error(error.message)
}
