import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'

import type { Estimate, TenantData } from '../domain/types'
import type { AppState } from './store'
import { createSupabaseRepository } from './supabase-repository'

const estimate: Estimate = {
  id: 'estimate-1',
  tenantId: 'tenant-1',
  number: 'P-2026-001',
  clientId: 'client-1',
  title: 'Original',
  status: 'draft',
  lines: [],
  milestones: [],
  discountType: 'none',
  discountValue: 0,
  vatRate: 21,
  clauses: '',
  validUntil: '2026-11-20',
  createdAt: '2026-10-21',
}

const data: TenantData = {
  tenant: {
    id: 'tenant-1',
    name: 'Empresa',
    taxId: '',
    email: '',
    phone: '',
    defaultVatRate: 21,
    defaultDepositPercent: 30,
    nextEstimateNumber: 2,
  },
  clients: [],
  catalog: [],
  estimates: [estimate],
  ledger: [],
  invoices: [],
}

describe('Supabase repository', () => {
  it('loads all pages of the shared collections and keeps tenants and estimate relations separate', async () => {
    const ledger = Array.from({ length: 1201 }, (_, index) => ({
      id: `ledger-${String(index).padStart(4, '0')}`,
      tenant_id: index === 1200 ? 'tenant-2' : 'tenant-1',
      kind: 'income',
      entry_date: '2026-01-01',
      amount_cents: 100,
    }))
    const tables: Record<string, Record<string, unknown>[]> = {
      tenants: [{ id: 'tenant-1' }, { id: 'tenant-2' }],
      clients: [],
      catalog_items: [],
      estimates: [
        {
          id: 'estimate-1',
          tenant_id: 'tenant-1',
          estimate_lines: [{ id: 'line-1' }],
          estimate_milestones: [{ id: 'milestone-1' }],
        },
      ],
      ledger_entries: ledger,
      invoices: [],
    }
    const calls: Array<{
      table: string
      columns: string
      order: string
      from: number
      to: number
    }> = []
    const supabase = {
      from: (table: string) => ({
        select: (columns: string) => ({
          order: (order: string) => ({
            range: async (from: number, to: number) => {
              calls.push({ table, columns, order, from, to })
              return { data: tables[table]?.slice(from, to + 1) ?? [], error: null }
            },
          }),
        }),
      }),
    } as unknown as SupabaseClient

    const state = await createSupabaseRepository(supabase).load()

    expect(state.tenants['tenant-1']?.ledger).toHaveLength(1200)
    expect(state.tenants['tenant-2']?.ledger.map((entry) => entry.id)).toEqual(['ledger-1200'])
    expect(state.tenants['tenant-1']?.estimates[0]?.lines[0]?.id).toBe('line-1')
    expect(state.tenants['tenant-1']?.estimates[0]?.milestones[0]?.id).toBe('milestone-1')
    expect(
      calls.filter((call) => call.table === 'ledger_entries').map(({ from, to }) => [from, to]),
    ).toEqual([
      [0, 499],
      [500, 999],
      [1000, 1499],
      [1201, 1700],
    ])
    expect(calls.every((call) => call.order === 'id')).toBe(true)
    expect(calls.find((call) => call.table === 'estimates')?.columns).toContain('estimate_lines(*)')
  })

  it('rejects the whole load when a later page fails', async () => {
    const supabase = {
      from: (table: string) => ({
        select: () => ({
          order: () => ({
            range: async (from: number) =>
              table !== 'ledger_entries'
                ? { data: [], error: null }
                : from === 0
                  ? { data: Array.from({ length: 500 }, (_, id) => ({ id })), error: null }
                  : { data: null, error: { message: 'denied' } },
          }),
        }),
      }),
    } as unknown as SupabaseClient

    await expect(createSupabaseRepository(supabase).load()).rejects.toThrow(
      'ledger_entries: denied',
    )
  })

  it('updates an existing estimate without sending its server-assigned number', async () => {
    const update = vi.fn().mockReturnValue({
      eq: () => ({ select: async () => ({ data: [{ id: estimate.id }], error: null }) }),
    })
    const supabase = { from: vi.fn(() => ({ update })) } as unknown as SupabaseClient
    const repository = createSupabaseRepository(supabase)
    const previous: AppState = { activeTenantId: 'tenant-1', tenants: { 'tenant-1': data } }
    const next: AppState = {
      ...previous,
      tenants: {
        'tenant-1': {
          ...data,
          estimates: [{ ...estimate, title: 'Corregido' }],
        },
      },
    }

    await repository.save(previous, next)

    expect(update).toHaveBeenCalledOnce()
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ title: 'Corregido' }))
    expect(update.mock.calls[0]?.[0]).not.toHaveProperty('number')
  })

  it('requests a reload after a numbered insert without loading the whole store itself', async () => {
    const insert = vi.fn(async () => ({ error: null }))
    const from = vi.fn(() => ({ insert }))
    const repository = createSupabaseRepository({ from } as unknown as SupabaseClient)
    const previous: AppState = {
      activeTenantId: 'tenant-1',
      tenants: { 'tenant-1': { ...data, estimates: [] } },
    }
    const next: AppState = { ...previous, tenants: { 'tenant-1': data } }

    await expect(repository.save(previous, next)).resolves.toEqual({ requiresReload: true })
    expect(from).toHaveBeenCalledExactlyOnceWith('estimates')
    expect(insert).toHaveBeenCalledOnce()
  })

  it('can repeat an interrupted save: the line deleted before the failure is written again', async () => {
    const line = {
      id: 'line-1',
      catalogItemId: null,
      description: 'Trabajo',
      kind: 'labor' as const,
      unit: 'ud',
      quantity: 1,
      unitPriceCents: 1000,
      discountPercent: 0,
    }
    const before: AppState = {
      activeTenantId: 'tenant-1',
      tenants: { 'tenant-1': { ...data, estimates: [{ ...estimate, lines: [line] }] } },
    }
    const after: AppState = {
      activeTenantId: 'tenant-1',
      tenants: {
        'tenant-1': {
          ...data,
          estimates: [{ ...estimate, lines: [{ ...line, description: 'Trabajo corregido' }] }],
        },
      },
    }
    const writes: string[] = []
    let failNext = true
    const from = vi.fn((table: string) => ({
      update: (values: Record<string, unknown>) => ({
        eq: () => ({
          select: async () => {
            if (table === 'estimate_lines' && failNext) {
              failNext = false
              return { data: null, error: { message: 'connection lost' } }
            }
            writes.push(`${table}:${String(values.description ?? values.title ?? '')}`)
            return { data: [{ id: 'x' }], error: null }
          },
        }),
      }),
    }))
    const repository = createSupabaseRepository({ from } as unknown as SupabaseClient)

    await expect(repository.save(before, after)).rejects.toThrow('connection lost')
    await expect(repository.save(before, after)).resolves.toBeUndefined()
    expect(writes).toContain('estimate_lines:Trabajo corregido')
  })

  it('rejects physical client removal before writing other changes', async () => {
    const client = {
      id: 'client-1',
      tenantId: 'tenant-1',
      name: 'Cliente',
      taxId: '',
      email: '',
      phone: '',
      address: '',
      notes: '',
    }
    const from = vi.fn()
    const repository = createSupabaseRepository({ from } as unknown as SupabaseClient)
    const previous: AppState = {
      activeTenantId: 'tenant-1',
      tenants: { 'tenant-1': { ...data, clients: [client] } },
    }
    const next: AppState = {
      ...previous,
      tenants: { 'tenant-1': { ...data, clients: [] } },
    }

    await expect(repository.save(previous, next)).rejects.toThrow('se archivan')
    expect(from).not.toHaveBeenCalled()
  })

  it.each(['milestone', 'estimate'])(
    'rejects removing a billed %s before deleting any rows',
    async (target) => {
      const before: TenantData = {
        ...data,
        estimates: [
          { ...estimate, milestones: [{ id: 'milestone', label: 'Señal', percent: 100 }] },
        ],
        invoices: [
          {
            id: 'invoice',
            tenantId: 'tenant-1',
            number: 'F-1',
            clientId: 'client-1',
            estimateId: estimate.id,
            milestoneId: 'milestone',
            workExtraId: null,
            concept: 'Señal',
            totalCents: 12100,
            paidCents: 0,
            vatRate: 21,
            status: 'issued',
            documentStatus: 'issued',
            emailAcceptedAt: null,
            issuedAt: '2026-11-01',
            dueDate: '2026-12-01',
          },
        ],
      }
      const from = vi.fn()
      const repository = createSupabaseRepository({ from } as unknown as SupabaseClient)
      const previous: AppState = { activeTenantId: 'tenant-1', tenants: { 'tenant-1': before } }
      const next: AppState = {
        ...previous,
        tenants: {
          'tenant-1': {
            ...before,
            estimates: target === 'estimate' ? [] : [estimate],
            invoices: [],
          },
        },
      }

      await expect(repository.save(previous, next)).rejects.toThrow('con facturas emitidas')
      expect(from).not.toHaveBeenCalled()
    },
  )

  it('explains a foreign key rejection when the linked invoice is absent from the local snapshot', async () => {
    const remove = vi.fn(() => ({
      in: async () => ({
        error: {
          code: '23503',
          message: 'violates foreign key constraint "invoices_milestone_id_tenant_id_fkey"',
        },
      }),
    }))
    const repository = createSupabaseRepository({
      from: () => ({ delete: remove }),
    } as unknown as SupabaseClient)
    const previous: AppState = {
      activeTenantId: 'tenant-1',
      tenants: {
        'tenant-1': {
          ...data,
          estimates: [
            { ...estimate, milestones: [{ id: 'milestone', label: 'Señal', percent: 100 }] },
          ],
        },
      },
    }
    const next: AppState = { ...previous, tenants: { 'tenant-1': data } }

    await expect(repository.save(previous, next)).rejects.toThrow(
      'No se puede eliminar un hito con facturas emitidas',
    )
  })

  it('still deletes unbilled milestones', async () => {
    const removeIds = vi.fn(async () => ({ error: null }))
    const from = vi.fn(() => ({ delete: () => ({ in: removeIds }) }))
    const repository = createSupabaseRepository({ from } as unknown as SupabaseClient)
    const previous: AppState = {
      activeTenantId: 'tenant-1',
      tenants: {
        'tenant-1': {
          ...data,
          estimates: [
            { ...estimate, milestones: [{ id: 'milestone', label: 'Señal', percent: 100 }] },
          ],
        },
      },
    }
    const next: AppState = { ...previous, tenants: { 'tenant-1': data } }

    await repository.save(previous, next)
    expect(from).toHaveBeenCalledExactlyOnceWith('estimate_milestones')
    expect(removeIds).toHaveBeenCalledExactlyOnceWith('id', ['milestone'])
  })
})
