import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  response: { data: null as unknown, error: null as null | { code: string } },
  tenant: '',
  id: '',
  inserted: null as Record<string, unknown> | null,
}))
vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({
    from: () => {
      const query = {
        delete: () => query,
        insert: async (row: Record<string, unknown>) => {
          mocks.inserted = row
          return { error: mocks.response.error }
        },
        eq: (key: string, value: string) => {
          if (key === 'tenant_id') mocks.tenant = value
          else mocks.id = value
          return query
        },
        select: () => query,
        maybeSingle: async () => mocks.response,
      }
      return query
    },
  }),
}))

import { addClientType, deleteClientType } from './client-types'

describe('adding client types', () => {
  it('returns the stable value it stored, so the new type can be selected at once', async () => {
    const value = await addClientType('tenant-a', '  Constructora  ', 3)
    expect(mocks.inserted).toEqual({
      tenant_id: 'tenant-a',
      value,
      label: 'Constructora',
      position: 3,
    })
    expect(value).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('explains a repeated name', async () => {
    mocks.response = { data: null, error: { code: '23505' } }
    await expect(addClientType('tenant-a', 'Constructora', 1)).rejects.toThrow(
      'Ya existe un tipo de cliente con ese nombre.',
    )
  })
})

beforeEach(() => {
  mocks.response = { data: null, error: null }
  mocks.tenant = ''
  mocks.id = ''
})

describe('deleting client types', () => {
  it('reports a foreign key conflict even if another session assigned the type', async () => {
    mocks.response = { data: null, error: { code: '23503' } }
    await expect(deleteClientType('tenant-a', 'type-a')).rejects.toThrow(
      'hay clientes que utilizan este tipo',
    )
    expect(mocks.tenant).toBe('tenant-a')
    expect(mocks.id).toBe('type-a')
  })

  it('does not report success when RLS or a concurrent delete hid the row', async () => {
    await expect(deleteClientType('tenant-a', 'type-a')).rejects.toThrow(
      'ya no existe o no tienes permiso',
    )
  })
})
