import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { expect, it, vi } from 'vitest'

import { createMenosLiosMcp, type MenosLiosMcpGrant } from './menoslios-mcp'

const grant: MenosLiosMcpGrant = {
  userId: 'user-test',
  companyId: 'company-test',
  scopes: ['clients:read', 'agenda:read'],
}
const clientId = 'c88282ce-72c2-4653-861c-ad9913a14000'

it('discovers the three tools and only passes authorized company context to adapters', async () => {
  const operations = {
    searchClients: vi.fn(async () => [
      { id: clientId, name: 'Cliente ficticio', email: 'not-in-result@example.test' },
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
      clients: [{ id: clientId, name: 'Cliente ficticio' }],
    })
    expect(operations.searchClients).toHaveBeenCalledWith(grant, 'Cliente')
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
  const operations = {
    searchClients: vi.fn(async () => []),
    listAgenda: vi.fn(async () => []),
    officeReads: {
      searchEstimates: vi.fn(async () => ({ estimates: [], truncated: false })),
      searchCatalog: vi.fn(async () => ({ items: [], truncated: false })),
      searchInventory: vi.fn(async () => ({ items: [], truncated: false })),
      listWork,
      listProjects: vi.fn(async () => ({ projects: [], truncated: false })),
      projectProfitability: vi.fn(async () => ({})),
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
    ])
    for (const tool of tools.slice(2)) {
      expect(tool.annotations?.readOnlyHint).toBe(true)
      expect(tool._meta?.securitySchemes).toEqual([{ type: 'oauth2', scopes: ['office:read'] }])
    }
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
    await Promise.all([anonymous.close(), old.close(), authorized.close()])
  }
})
