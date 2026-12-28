import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exportAllTablesBackupCsv } from '../lib/backupExport'
import { getSupabaseClient } from '../lib/supabase'
import { todayColomboDate } from '../types/masterData'

vi.mock('../lib/supabase', () => ({ getSupabaseClient: vi.fn() }))

const BACKUP_TABLES = [
  'profiles',
  'products',
  'product_costs',
  'customers',
  'customer_prices',
  'suppliers',
  'purchases',
  'purchase_items',
  'stock_movements',
  'deliveries',
  'delivery_items',
  'delivery_item_costs',
  'payments',
]

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Step 5 Owner CSV backup', () => {
  it('exports every business table into one CSV download', async () => {
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:backup')
    const revokeObjectURL = vi.fn()
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: createObjectURL })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: revokeObjectURL })

    let clicked: HTMLAnchorElement | null = null
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked = this
    })

    const fromMock = vi.fn((table: string) => ({
      select: vi.fn(async () => ({ data: [{ id: '1', table }], error: null })),
    }))
    vi.mocked(getSupabaseClient).mockReturnValue({
      from: fromMock,
    } as unknown as ReturnType<typeof getSupabaseClient>)

    const rowCount = await exportAllTablesBackupCsv()

    expect(rowCount).toBe(BACKUP_TABLES.length)
    expect(fromMock.mock.calls.map((call) => call[0])).toEqual(BACKUP_TABLES)

    const blobArg = createObjectURL.mock.calls[0]?.[0]
    expect(blobArg).toBeInstanceOf(Blob)
    if (!blobArg) throw new Error('backup blob was not created')
    const csv = await blobArg.text()
    expect(csv).toContain('### TABLE: profiles (1 rows) ###')
    expect(csv).toContain('### TABLE: payments (1 rows) ###')
    expect(csv).toContain('id,table')
    expect(csv).toContain('1,payments')

    const anchor = clicked as HTMLAnchorElement | null
    expect(anchor).not.toBeNull()
    expect(anchor?.download).toBe(`SRT_Egg_Center_Backup_${todayColomboDate()}.csv`)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:backup')
  })

  it('stops and reports the table name when a table cannot be read (owner-only RLS)', async () => {
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:backup')
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: createObjectURL })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: vi.fn() })
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    const fromMock = vi.fn((table: string) => ({
      select: vi.fn(async () =>
        table === 'payments'
          ? { data: null, error: { message: 'permission denied' } }
          : { data: [], error: null }
      ),
    }))
    vi.mocked(getSupabaseClient).mockReturnValue({
      from: fromMock,
    } as unknown as ReturnType<typeof getSupabaseClient>)

    await expect(exportAllTablesBackupCsv()).rejects.toThrow('Backup failed on payments: permission denied')
    expect(createObjectURL).not.toHaveBeenCalled()
    expect(clickSpy).not.toHaveBeenCalled()
  })
})
