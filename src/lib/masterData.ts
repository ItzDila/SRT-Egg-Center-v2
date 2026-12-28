import { getSupabaseClient } from './supabase'
import type {
  Customer,
  CustomerPrice,
  CustomerType,
  PurchaseItemInput,
  PurchaseRecord,
  StockMovement,
  StockSummaryItem,
  Supplier,
} from '../types/masterData'

export async function fetchStockSummary(): Promise<StockSummaryItem[]> {
  const { data, error } = await getSupabaseClient().rpc('get_stock_summary')
  if (error) throw new Error(error.message)
  return (data ?? []).map((row: Record<string, unknown>) => ({
    id: String(row.id),
    name: String(row.name),
    unit: row.unit as 'eggs' | 'L',
    sale_price: Number(row.sale_price),
    low_stock_level: Number(row.low_stock_level),
    active: Boolean(row.active),
    current_qty: Number(row.current_qty),
    average_cost: Number(row.average_cost),
    has_movements: Boolean(row.has_movements),
  }))
}

export async function updateProductSettings(
  productId: string,
  salePrice: number,
  lowStockLevel: number
): Promise<void> {
  const { error } = await getSupabaseClient().rpc('update_product_settings', {
    p_product_id: productId,
    p_sale_price: salePrice,
    p_low_stock_level: lowStockLevel,
  })
  if (error) throw new Error(error.message)
}

export async function saveOpeningStock(
  productId: string,
  qty: number,
  unitCost: number
): Promise<void> {
  const { error } = await getSupabaseClient().rpc('save_opening_stock', {
    p_product_id: productId,
    p_qty: qty,
    p_unit_cost: unitCost,
  })
  if (error) throw new Error(error.message)
}

export async function savePurchase(params: {
  id: string
  supplierId: string
  purchaseDate: string
  notes: string
  items: PurchaseItemInput[]
}): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('save_purchase', {
    p_id: params.id,
    p_supplier_id: params.supplierId,
    p_purchase_date: params.purchaseDate,
    p_notes: params.notes,
    p_items: params.items,
  })
  if (error) throw new Error(error.message)
  return String(data)
}

export async function adjustStock(params: {
  id: string
  productId: string
  qtyDelta: number
  reason: string
}): Promise<void> {
  const { error } = await getSupabaseClient().rpc('adjust_stock', {
    p_id: params.id,
    p_product_id: params.productId,
    p_qty_delta: params.qtyDelta,
    p_reason: params.reason,
  })
  if (error) throw new Error(error.message)
}

export async function voidPurchase(purchaseId: string, reason: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('void_purchase', {
    p_purchase_id: purchaseId,
    p_reason: reason,
  })
  if (error) throw new Error(error.message)
}

export async function fetchStockMovements(limit = 50): Promise<StockMovement[]> {
  const { data, error } = await getSupabaseClient()
    .from('stock_movements')
    .select('seq, id, product_id, qty, movement_type, reference_id, reason, unit_cost, created_at, product:products(name, unit)')
    .order('seq', { ascending: false })
    .limit(limit)
  if (error) throw new Error(error.message)
  return (data ?? []).map((row) => ({
    ...row,
    qty: Number(row.qty),
    unit_cost: row.unit_cost === null ? null : Number(row.unit_cost),
    product: Array.isArray(row.product) ? row.product[0] : row.product,
  })) as StockMovement[]
}

export async function fetchRecentPurchases(limit = 20): Promise<PurchaseRecord[]> {
  const { data, error } = await getSupabaseClient()
    .from('purchases')
    .select(
      'id, supplier_id, purchase_date, notes, voided, void_reason, created_at, supplier:suppliers(name), purchase_items(id, product_id, qty, unit_cost, product:products(name, unit))'
    )
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error(error.message)
  return (data ?? []).map((row) => ({
    ...row,
    supplier: Array.isArray(row.supplier) ? row.supplier[0] : row.supplier,
    purchase_items: (row.purchase_items ?? []).map((pi: Record<string, unknown>) => ({
      id: String(pi.id),
      product_id: String(pi.product_id),
      qty: Number(pi.qty),
      unit_cost: Number(pi.unit_cost),
      product: Array.isArray(pi.product) ? pi.product[0] : (pi.product as { name: string; unit: 'eggs' | 'L' } | null),
    })),
  })) as PurchaseRecord[]
}

// Customers
export async function fetchCustomers(): Promise<Customer[]> {
  const { data, error } = await getSupabaseClient()
    .from('customers')
    .select('id, name, type, phone, address, opening_balance, active, created_at, updated_at')
    .order('name', { ascending: true })
  if (error) throw new Error(error.message)
  return (data ?? []).map((c) => ({ ...c, opening_balance: Number(c.opening_balance) })) as Customer[]
}

export async function saveCustomer(input: {
  id?: string
  name: string
  type: CustomerType
  phone: string
  address: string
  opening_balance: number
}): Promise<void> {
  const supabase = getSupabaseClient()
  const payload = {
    name: input.name.trim(),
    type: input.type,
    phone: input.phone.trim(),
    address: input.address.trim(),
    opening_balance: Number(input.opening_balance.toFixed(2)),
  }
  const { error } = input.id
    ? await supabase.from('customers').update(payload).eq('id', input.id)
    : await supabase.from('customers').insert(payload)
  if (error) throw new Error(error.message)
}

export async function setCustomerActive(id: string, active: boolean): Promise<void> {
  const { error } = await getSupabaseClient().from('customers').update({ active }).eq('id', id)
  if (error) throw new Error(error.message)
}

export async function fetchCustomerPrices(customerId: string): Promise<CustomerPrice[]> {
  const { data, error } = await getSupabaseClient()
    .from('customer_prices')
    .select('id, customer_id, product_id, price')
    .eq('customer_id', customerId)
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => ({ ...r, price: Number(r.price) })) as CustomerPrice[]
}

export async function upsertCustomerPrice(
  customerId: string,
  productId: string,
  price: number | null
): Promise<void> {
  const supabase = getSupabaseClient()
  if (price === null) {
    const { error } = await supabase
      .from('customer_prices')
      .delete()
      .eq('customer_id', customerId)
      .eq('product_id', productId)
    if (error) throw new Error(error.message)
    return
  }
  const { error } = await supabase
    .from('customer_prices')
    .upsert(
      { customer_id: customerId, product_id: productId, price: Number(price.toFixed(2)) },
      { onConflict: 'customer_id,product_id' }
    )
  if (error) throw new Error(error.message)
}

// Suppliers
export async function fetchSuppliers(): Promise<Supplier[]> {
  const { data, error } = await getSupabaseClient()
    .from('suppliers')
    .select('id, name, phone, address, active, created_at, updated_at')
    .order('name', { ascending: true })
  if (error) throw new Error(error.message)
  return (data ?? []) as Supplier[]
}

export async function saveSupplier(input: {
  id?: string
  name: string
  phone: string
  address: string
}): Promise<void> {
  const supabase = getSupabaseClient()
  const payload = {
    name: input.name.trim(),
    phone: input.phone.trim(),
    address: input.address.trim(),
  }
  const { error } = input.id
    ? await supabase.from('suppliers').update(payload).eq('id', input.id)
    : await supabase.from('suppliers').insert(payload)
  if (error) throw new Error(error.message)
}

export async function setSupplierActive(id: string, active: boolean): Promise<void> {
  const { error } = await getSupabaseClient().from('suppliers').update({ active }).eq('id', id)
  if (error) throw new Error(error.message)
}
