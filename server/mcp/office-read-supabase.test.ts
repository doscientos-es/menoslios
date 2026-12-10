import { createClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'

import { type MenosLiosMcpGrant } from './menoslios-mcp'
import { officeReadOperations } from './office-read-supabase'

const fixtureId = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const grant: MenosLiosMcpGrant = {
  userId: fixtureId(1),
  companyId: fixtureId(2),
  scopes: ['office:read'],
}
const clientId = fixtureId(3)

function setup(responses: unknown[], allowed = true) {
  const calls: { url: URL; body: unknown }[] = []
  const database = createClient('https://fixture.supabase.co', 'synthetic-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        calls.push({
          url: new URL(
            typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
          ),
          body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
        })
        if (!responses.length) throw new Error('Unexpected database call')
        return Response.json(responses.shift())
      },
    },
  })
  const accessCheck = vi.fn(async () => {
    if (!allowed) throw new Error('Access revoked')
  })
  return { calls, accessCheck, operations: officeReadOperations(database, accessCheck) }
}

describe('MCP office queries', () => {
  it('uses the Lía estimate rules and shares only customer-facing summary fields', async () => {
    const estimate = {
      id: fixtureId(4),
      number: 'P-1',
      title: 'Revisión',
      status: 'sent',
      vat_rate: 21,
      discount_type: 'none',
      valid_until: '2026-12-10',
      document_format: 'table',
      document_sections: [],
      estimate_lines: [
        {
          kind: 'material',
          quantity: 2,
          unit_price_cents: 500,
          discount_percent: 0,
          details: 'Do not share',
        },
      ],
      customer_email: 'sample@example.test',
    }
    const { operations, calls, accessCheck } = setup([
      [
        estimate,
        {
          ...estimate,
          id: fixtureId(5),
          estimate_lines: Array(6).fill(estimate.estimate_lines[0]),
        },
      ],
    ])
    const result = await operations.searchEstimates(grant, {
      status: 'sent',
      query: 'P-1',
      clientId,
    })
    expect(accessCheck).toHaveBeenCalledWith(grant)
    expect(calls[0]?.url.pathname).toBe('/rest/v1/estimates')
    expect(calls[0]?.url.searchParams.get('tenant_id')).toBe(`eq.${grant.companyId}`)
    expect(calls[0]?.url.searchParams.get('client_id')).toBe(`eq.${clientId}`)
    expect(calls[0]?.url.searchParams.get('status')).toBe('eq.sent')
    expect(result).toEqual({
      nextPage: null,
      estimates: [
        {
          id: estimate.id,
          number: 'P-1',
          title: 'Revisión',
          status: 'sent',
          validUntil: '2026-12-10',
          totalCents: 1210,
          url: `https://app.menoslios.com/presupuestos/${estimate.id}`,
        },
        {
          id: fixtureId(5),
          number: 'P-1',
          title: 'Revisión',
          status: 'sent',
          validUntil: '2026-12-10',
          totalCents: null,
          url: `https://app.menoslios.com/presupuestos/${fixtureId(5)}`,
        },
      ],
      truncated: false,
    })
  })

  it('distinguishes no price from zero and gates stock on the procurement module', async () => {
    const item = {
      id: fixtureId(4),
      sku: 'REF-1',
      name: 'Cable',
      unit: 'm',
      kind: 'material',
      unit_price_cents: null,
      warehouse_notes: 'Do not share',
    }
    const second = { ...item, id: fixtureId(5), sku: 'REF-2', unit_price_cents: 0 }
    const { operations, calls } = setup([
      [item, second],
      false,
      true,
      [item, second],
      [{ catalog_item_id: second.id, quantity: 0 }],
    ])
    const catalog = await operations.searchCatalog(grant, 'REF')
    expect(catalog.items).toEqual([
      {
        id: item.id,
        reference: 'REF-1',
        name: 'Cable',
        unit: 'm',
        kind: 'material',
        unitPriceCents: null,
      },
      {
        id: second.id,
        reference: 'REF-2',
        name: 'Cable',
        unit: 'm',
        kind: 'material',
        unitPriceCents: 0,
      },
    ])
    await expect(operations.searchInventory(grant, 'REF')).rejects.toThrow(
      'Inventory access denied',
    )
    expect(calls).toHaveLength(2)
    const inventory = await operations.searchInventory(grant, 'REF')
    expect(inventory.items).toEqual([
      { id: item.id, reference: 'REF-1', name: 'Cable', unit: 'm', stock: null },
      { id: second.id, reference: 'REF-2', name: 'Cable', unit: 'm', stock: 0 },
    ])
    expect(calls[1]?.url.pathname).toBe('/rest/v1/rpc/can_use_procurement')
    expect(calls[1]?.body).toEqual({ p_tenant: grant.companyId })
    expect(calls[4]?.url.searchParams.get('tenant_id')).toBe(`eq.${grant.companyId}`)
  })

  it('scopes work orders, caps results and repeats the access check before reading', async () => {
    const listed = Array.from({ length: 11 }, (_, i) => ({
      id: fixtureId(i + 10),
      title: 'Instalación',
      status: 'completed',
      source_snapshot: { note: 'Do not share' },
    }))
    const { operations, calls } = setup([listed])
    const result = await operations.listWork(grant, { status: 'completed', clientId })
    expect(result.work).toHaveLength(10)
    expect(result.truncated).toBe(true)
    expect(result.work[0]).toEqual({
      id: listed[0]?.id,
      title: 'Instalación',
      status: 'completed',
      url: `https://app.menoslios.com/trabajos/${listed[0]?.id}`,
    })
    expect(calls[0]?.url.searchParams.get('tenant_id')).toBe(`eq.${grant.companyId}`)
    expect(calls[0]?.url.searchParams.get('client_id')).toBe(`eq.${clientId}`)
    expect(calls[0]?.url.searchParams.get('status')).toBe('eq.completed')
    expect(calls[0]?.url.searchParams.get('limit')).toBe('11')
    const denied = setup([], false)
    await expect(denied.operations.listWork(grant, {})).rejects.toThrow('Access revoked')
    expect(denied.calls).toEqual([])
  })
})

it('bounds project searches to the connected company and refuses unknown project profitability', async () => {
  const project = {
    estimate_id: fixtureId(10),
    title: 'Instalación',
    estimate_number: 'P-10',
    client_name: 'Cliente ficticio',
    project_status: 'in_progress',
  }
  const { operations, calls, accessCheck } = setup([[project], null])
  expect(await operations.listProjects(grant, 'Instalación')).toEqual({
    projects: [
      {
        id: project.estimate_id,
        title: project.title,
        number: project.estimate_number,
        clientName: project.client_name,
        status: project.project_status,
        url: `https://app.menoslios.com/proyectos/${project.estimate_id}`,
      },
    ],
    truncated: false,
  })
  expect(calls[0]?.url.searchParams.get('tenant_id')).toBe(`eq.${grant.companyId}`)
  await expect(operations.projectProfitability(grant, fixtureId(11))).rejects.toThrow()
  expect(calls[1]?.url.searchParams.get('tenant_id')).toBe(`eq.${grant.companyId}`)
  expect(accessCheck).toHaveBeenCalledTimes(2)
})

it('denies project reads when membership is revoked', async () => {
  const { operations, calls } = setup([], false)
  await expect(operations.listProjects(grant)).rejects.toThrow('Access revoked')
  await expect(operations.projectProfitability(grant, fixtureId(10))).rejects.toThrow(
    'Access revoked',
  )
  expect(calls).toHaveLength(0)
})

it('lists every estimate in pages without requiring a search term', async () => {
  const estimate = {
    id: fixtureId(10),
    number: 'P-1',
    title: 'Trabajo',
    status: 'draft',
    vat_rate: 21,
    discount_type: 'none',
    valid_until: '2027-01-01',
    document_format: 'table',
    document_sections: [],
    estimate_lines: [],
  }
  const { operations, calls } = setup([
    Array.from({ length: 51 }, (_, index) => ({ ...estimate, id: fixtureId(100 + index) })),
    [{ ...estimate, id: fixtureId(200) }],
  ])
  const first = await operations.searchEstimates(grant, {})
  expect(first.estimates).toHaveLength(50)
  expect(first.nextPage).toBe(1)
  const second = await operations.searchEstimates(grant, { page: 1 })
  expect(second.estimates).toHaveLength(1)
  expect(second.nextPage).toBeNull()
  expect(calls[0]?.url.searchParams.get('tenant_id')).toBe(`eq.${grant.companyId}`)
  expect(calls[1]?.url.searchParams.get('offset')).toBe('50')
  expect(calls[1]?.url.searchParams.get('limit')).toBe('51')
})
