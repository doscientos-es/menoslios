import { describe, expect, it, vi } from 'vitest'

import { supplierProfileSchema } from '../domain/supplier-profile'
import { listSuppliers, saveSupplier } from './inventory-repository'

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  order: vi.fn(),
  upsert: vi.fn(),
}))

vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({ from: mocks.from }),
}))

describe('supplier fiscal profile repository', () => {
  it('saves normalized fiscal fields and reads them scoped to the supplier tenant', async () => {
    const profile = {
      contact_name: 'Ana Vidal',
      legal_name: 'Ferretería Vidal SL',
      tax_id: 'ESB12345678',
      fiscal_address: 'Calle Mayor 11',
      fiscal_postcode: '08001',
      fiscal_city: 'Barcelona',
      fiscal_region: 'Barcelona',
      fiscal_country: 'España',
    }
    const record = {
      id: 'supplier',
      tenant_id: 'tenant',
      name: 'Vidal',
      email: '',
      phone: '',
      ...profile,
    }
    mocks.from.mockReturnValue({ select: mocks.select, upsert: mocks.upsert })
    mocks.upsert.mockResolvedValue({ error: null })
    mocks.select.mockReturnValue({ eq: mocks.eq })
    mocks.eq.mockReturnValue({ order: mocks.order })
    mocks.order.mockResolvedValue({ data: [record], error: null })

    await saveSupplier({ ...record, legal_name: '  Ferretería Vidal SL  ' })
    expect(mocks.from).toHaveBeenCalledWith('suppliers')
    expect(mocks.upsert).toHaveBeenCalledWith(record)

    await expect(listSuppliers('tenant')).resolves.toEqual([record])
    expect(mocks.select.mock.calls[0]?.[0].split(',')).toEqual(
      expect.arrayContaining(Object.keys(profile)),
    )
    expect(mocks.eq).toHaveBeenCalledWith('tenant_id', 'tenant')
  })

  it('allows an incomplete profile but rejects values larger than storage allows', () => {
    expect(supplierProfileSchema.parse({})).toMatchObject({ tax_id: '', fiscal_country: '' })
    expect(supplierProfileSchema.safeParse({ tax_id: 'a'.repeat(33) }).success).toBe(false)
  })
})
