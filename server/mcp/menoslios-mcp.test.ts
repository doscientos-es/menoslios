import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { expect, it, vi } from 'vitest'

import { createMenosLiosMcp, type MenosLiosMcpGrant } from './menoslios-mcp'

const grant: MenosLiosMcpGrant = {
  userId: 'user-test',
  companyId: 'company-test',
  scopes: ['clients:read', 'agenda:read'],
}
const createdAt = '2026-12-17T10:00:00Z'
const clientId = 'c88282ce-72c2-4653-861c-ad9913a14000'

it('discovers the three tools and only passes authorized company context to adapters', async () => {
  const operations = {
    searchClients: vi.fn(async () => [
      {
        id: clientId,
        name: 'Cliente ficticio',
        created_at: createdAt,
        email: 'not-in-result@example.test',
      },
    ]),
    listAgenda: vi.fn(async () => []),
    prepareEstimate: vi.fn(async () => ({ reviewUrl: '/presupuestos/nuevo?review=demo' })),
  }
  const server = createMenosLiosMcp(grant, operations)
  const client = new Client({ name: 'test', version: '1.0.0' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()

  await server.connect(serverTransport)
  await client.connect(clientTransport)
  try {
    expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual([
      'buscar_clientes',
      'consultar_agenda',
      'preparar_presupuesto',
    ])
    const result = await client.callTool({
      name: 'buscar_clientes',
      arguments: { query: ' Cliente ', companyId: 'empresa-no-autorizada' },
    })
    expect(result.structuredContent).toEqual({
      clients: [{ id: clientId, name: 'Cliente ficticio', createdAt }],
      nextPage: null,
    })
    expect(operations.searchClients).toHaveBeenCalledWith(grant, {
      query: 'Cliente',
      page: 0,
      pageSize: 50,
      order: 'name',
    })
    const invalid = await client.callTool({
      name: 'consultar_agenda',
      arguments: { day: '2026-02-31' },
    })
    expect(invalid.isError).toBe(true)
    expect(operations.listAgenda).not.toHaveBeenCalled()
    const denied = await client.callTool({
      name: 'preparar_presupuesto',
      arguments: {
        clientId,
        title: 'Revisión de una instalación',
        suggestion: { message: 'Revisar antes de guardar', lines: [] },
      },
    })
    expect(denied.isError).toBe(true)
    expect(operations.prepareEstimate).not.toHaveBeenCalled()
  } finally {
    await client.close()
    await server.close()
  }
})

it('lists the office tools as read-only and requires their explicit scope before reading', async () => {
  const listWork = vi.fn(async () => ({ work: [], truncated: false }))
  const projectProfitability = vi.fn(async () => ({ marginCents: 500 }))
  const operations = {
    searchClients: vi.fn(async () => []),
    listAgenda: vi.fn(async () => []),
    officeReads: {
      searchEstimates: vi.fn(async () => ({ estimates: [], truncated: false, nextPage: null })),
      searchCatalog: vi.fn(async () => ({ items: [], truncated: false })),
      searchInventory: vi.fn(async () => ({ items: [], truncated: false })),
      listWork,
      listProjects: vi.fn(async () => ({ projects: [], truncated: false })),
      projectProfitability,
    },
  }
  async function connected(
    scopes: MenosLiosMcpGrant['scopes'],
    requireOAuth = false,
    discoveryOnly = false,
  ) {
    const server = createMenosLiosMcp(
      { ...grant, scopes },
      discoveryOnly
        ? { searchClients: operations.searchClients, listAgenda: operations.listAgenda }
        : operations,
      { challenge: 'Bearer scope="office:read"', requireOAuth, discoverOfficeReads: true },
    )
    const client = new Client({ name: 'test', version: '1.0.0' })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    await server.connect(serverTransport)
    await client.connect(clientTransport)
    return {
      client,
      close: async () => {
        await client.close()
        await server.close()
      },
    }
  }

  const anonymous = await connected([], true, true)
  const old = await connected(['clients:read', 'agenda:read'])
  const authorized = await connected(['office:read'])
  const financial = await connected(['profitability:read'])
  try {
    const tools = (await anonymous.client.listTools()).tools
    expect(tools.map((tool) => tool.name)).toEqual([
      'buscar_clientes',
      'consultar_agenda',
      'buscar_presupuestos',
      'buscar_proyectos',
      'consultar_rentabilidad_proyecto',
      'buscar_catalogo',
      'consultar_stock',
      'consultar_trabajos',
      'consultar_trabajos_por_facturar',
    ])
    for (const tool of tools.slice(2)) {
      expect(tool.annotations?.readOnlyHint).toBe(true)
      const scope =
        tool.name === 'consultar_trabajos_por_facturar'
          ? 'billing:read'
          : tool.name === 'buscar_proyectos'
            ? 'projects:read'
            : tool.name === 'consultar_rentabilidad_proyecto'
              ? 'profitability:read'
              : 'office:read'
      expect(tool._meta?.securitySchemes).toEqual([{ type: 'oauth2', scopes: [scope] }])
    }
    expect(
      (await authorized.client.callTool({ name: 'consultar_trabajos_por_facturar', arguments: {} }))
        .isError,
    ).toBe(true)
    const profitRequest = {
      name: 'consultar_rentabilidad_proyecto',
      arguments: { projectId: clientId },
    }
    expect((await authorized.client.callTool(profitRequest)).isError).toBe(true)
    expect(projectProfitability).not.toHaveBeenCalled()
    expect((await financial.client.callTool(profitRequest)).structuredContent).toEqual({
      marginCents: 500,
    })
    const request = { name: 'consultar_trabajos', arguments: { status: 'completed' } }
    expect((await anonymous.client.callTool(request)).isError).toBe(true)
    expect((await old.client.callTool(request)).isError).toBe(true)
    expect(
      (
        await authorized.client.callTool({
          ...request,
          arguments: { ...request.arguments, companyId: 'other-company' },
        })
      ).isError,
    ).toBe(true)
    expect(listWork).not.toHaveBeenCalled()
    expect((await authorized.client.callTool(request)).structuredContent).toEqual({
      work: [],
      truncated: false,
    })
    expect(listWork).toHaveBeenCalledWith(
      { ...grant, scopes: ['office:read'] },
      { status: 'completed' },
    )
  } finally {
    await Promise.all([anonymous.close(), old.close(), authorized.close(), financial.close()])
  }
})

it('requires explicit write scopes before creating clients or estimates', async () => {
  const createClient = vi.fn(async () => ({ clientId }))
  const createEstimate = vi.fn(async () => ({ estimateId: clientId }))
  const operations = {
    searchClients: vi.fn(async () => []),
    listAgenda: vi.fn(async () => []),
    clientWrites: { create: createClient, update: vi.fn(async () => ({})) },
    estimateWrites: {
      create: createEstimate,
      update: vi.fn(async () => ({})),
      detail: vi.fn(async () => ({})),
      updateLine: vi.fn(async () => ({})),
    },
  }
  const server = createMenosLiosMcp(grant, operations)
  const client = new Client({ name: 'test', version: '1.0.0' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  try {
    const result = await client.callTool({
      name: 'crear_cliente',
      arguments: {
        operationId: clientId,
        name: 'Cliente ficticio',
        taxId: '',
        email: '',
        phone: '',
        address: '',
        billingAddress: '',
        notes: '',
      },
    })
    expect(result.isError).toBe(true)
    expect(createClient).not.toHaveBeenCalled()
    const budget = await client.callTool({
      name: 'crear_presupuesto',
      arguments: {
        operationId: clientId,
        clientId,
        title: 'Trabajo',
        validUntil: '2027-01-01',
        vatRate: 21,
        lines: [
          { description: 'Trabajo', kind: 'labor', unit: 'ud', quantity: 1, unitPriceCents: 5000 },
        ],
      },
    })
    expect(budget.isError).toBe(true)
    expect(createEstimate).not.toHaveBeenCalled()
  } finally {
    await client.close()
    await server.close()
  }
})

it('lists clients in pages and signals when more results are available', async () => {
  const searchClients = vi.fn(
    async (_grant, { page, pageSize }: { page: number; pageSize: number }) =>
      Array.from({ length: page === 0 ? pageSize + 1 : 2 }, (_, index) => ({
        id: `${page}-${index}`,
        name: `Cliente ${index}`,
        created_at: createdAt,
      })),
  )
  const server = createMenosLiosMcp(grant, { searchClients, listAgenda: async () => [] })
  const client = new Client({ name: 'test', version: '1.0.0' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  try {
    const first = await client.callTool({ name: 'buscar_clientes', arguments: {} })
    expect(first.structuredContent).toMatchObject({ nextPage: 1 })
    expect((first.structuredContent as { clients: unknown[] }).clients).toHaveLength(50)
    const second = await client.callTool({ name: 'buscar_clientes', arguments: { page: 1 } })
    expect(second.structuredContent).toMatchObject({ nextPage: null })
    expect(searchClients).toHaveBeenLastCalledWith(grant, {
      query: '',
      page: 1,
      pageSize: 50,
      order: 'name',
    })
    const recent = await client.callTool({
      name: 'buscar_clientes',
      arguments: { order: 'newest', pageSize: 1 },
    })
    expect(recent.structuredContent).toEqual({
      clients: [{ id: '0-0', name: 'Cliente 0', createdAt }],
      nextPage: 1,
    })
    expect(searchClients).toHaveBeenLastCalledWith(grant, {
      query: '',
      page: 0,
      pageSize: 1,
      order: 'newest',
    })
    expect(
      (await client.callTool({ name: 'buscar_clientes', arguments: { pageSize: 51 } })).isError,
    ).toBe(true)
    expect(searchClients).toHaveBeenCalledTimes(3)
  } finally {
    await client.close()
    await server.close()
  }
})

it('validates agenda dates and preserves pagination at the RPC boundary', async () => {
  const listAgendaPeriod = vi.fn(async () =>
    Array.from({ length: 50 }, (_, index) => ({
      id: String(index),
      title: 'Visita ficticia',
      clientName: 'Cliente ficticio',
      locationName: 'Centro ficticio',
      status: 'scheduled',
      startsAt: '2026-12-01T10:00:00Z',
      endsAt: '2026-12-01T11:00:00Z',
    })),
  )
  const server = createMenosLiosMcp(grant, {
    searchClients: async () => [],
    listAgenda: async () => [],
    listAgendaPeriod,
  })
  const client = new Client({ name: 'test', version: '1.0.0' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  try {
    const call = (to: string) =>
      client.callTool({
        name: 'consultar_agenda_periodo',
        arguments: { from: '2026-12-01', to },
      })
    expect((await call('2027-01-01')).isError).toBe(true)
    expect((await call('2026-11-30')).isError).toBe(true)
    expect(listAgendaPeriod).not.toHaveBeenCalled()
    const result = await call('2026-12-31')
    expect(result.structuredContent).toMatchObject({ nextPage: 1 })
    expect((result.structuredContent as { entries: unknown[] }).entries).toHaveLength(50)
    expect(listAgendaPeriod).toHaveBeenCalledWith(grant, {
      from: '2026-12-01',
      to: '2026-12-31',
      page: 0,
    })
  } finally {
    await client.close()
    await server.close()
  }
})
