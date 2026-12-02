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
