import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

import {
  estimateDraftProposalSchema,
  type EstimateDraftProposal,
} from '../../src/features/ai/domain/chat-tools'

export type MenosLiosMcpScope = 'clients:read' | 'agenda:read' | 'estimates:draft' | 'office:read'

/** Resolved server-side from an authenticated, company-specific grant, never from tool input. */
export type MenosLiosMcpGrant = Readonly<{
  userId: string
  companyId: string
  scopes: readonly MenosLiosMcpScope[]
}>

type ClientMatch = { id: string; name: string }
type AgendaEntry = { title: string; startsAt: string; endsAt: string }
type DraftReview = { reviewUrl: string }

/** Adapters must recheck current membership and operation permissions on every call. */
export type MenosLiosMcpOperations = {
  searchClients(grant: MenosLiosMcpGrant, query: string): Promise<readonly ClientMatch[]>
  listAgenda(grant: MenosLiosMcpGrant, day: string): Promise<readonly AgendaEntry[]>
  prepareEstimate?(grant: MenosLiosMcpGrant, input: EstimateDraftProposal): Promise<DraftReview>
}

const readOnly = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
}

export function createMenosLiosMcp(
  grant: MenosLiosMcpGrant,
  operations: MenosLiosMcpOperations,
  authorization?: { challenge: string; requireOAuth: boolean; discoverEstimateReview?: boolean },
) {
  const server = new McpServer({ name: 'menoslios', version: '0.1.0' })

  async function run<T extends Record<string, unknown>>(
    scope: MenosLiosMcpScope,
    operation: () => Promise<T>,
  ) {
    if (authorization?.requireOAuth) {
      return {
        isError: true,
        content: [
          { type: 'text' as const, text: 'Conecta tu cuenta de Menos Líos para continuar.' },
        ],
        _meta: { 'mcp/www_authenticate': [authorization.challenge] },
      }
    }
    if (!grant.scopes.includes(scope)) {
      return {
        isError: true,
        content: [
          {
            type: 'text' as const,
            text: 'Vuelve a conectar Menos Líos para autorizar esta herramienta.',
          },
        ],
        ...(authorization && { _meta: { 'mcp/www_authenticate': [authorization.challenge] } }),
      }
    }

    try {
      const result = await operation()
      return {
        structuredContent: result,
        content: [{ type: 'text' as const, text: JSON.stringify(result) }],
      }
    } catch {
      return {
        isError: true,
        content: [{ type: 'text' as const, text: 'No se pudo completar la acción en Menos Líos.' }],
      }
    }
  }

  server.registerTool(
    'buscar_clientes',
    {
      title: 'Buscar clientes',
      description:
        'Busca clientes por nombre en la empresa conectada. No devuelve datos de contacto.',
      inputSchema: { query: z.string().trim().min(2).max(100) },
      annotations: readOnly,
      ...(authorization && {
        _meta: { securitySchemes: [{ type: 'oauth2', scopes: ['clients:read'] }] },
      }),
    },
    ({ query }) =>
      run('clients:read', async () => ({
        clients: (await operations.searchClients(grant, query))
          .slice(0, 10)
          .map(({ id, name }) => ({ id, name })),
      })),
  )

  server.registerTool(
    'consultar_agenda',
    {
      title: 'Consultar agenda',
      description:
        'Consulta los trabajos visibles en un día de la agenda. Usa fecha local de la empresa.',
      inputSchema: { day: z.string().date() },
      annotations: readOnly,
      ...(authorization && {
        _meta: { securitySchemes: [{ type: 'oauth2', scopes: ['agenda:read'] }] },
      }),
    },
    ({ day }) =>
      run('agenda:read', async () => ({
        entries: (await operations.listAgenda(grant, day))
          .slice(0, 20)
          .map(({ title, startsAt, endsAt }) => ({ title, startsAt, endsAt })),
      })),
  )

  const prepareEstimate = operations.prepareEstimate?.bind(operations)
  if (prepareEstimate || authorization?.discoverEstimateReview)
    server.registerTool(
      'preparar_presupuesto',
      {
        title: 'Preparar borrador de presupuesto',
        description:
          'Prepara una propuesta temporal para revisar en Menos Líos sin guardar ni enviar un presupuesto. Identifica el cliente con buscar_clientes. Usa precios en céntimos solo si el usuario los dio o constan en el catálogo; si faltan, usa null. No inventes importes ni selecciones un cliente ambiguo.',
        inputSchema: estimateDraftProposalSchema.shape,
        ...(authorization && {
          _meta: { securitySchemes: [{ type: 'oauth2', scopes: ['estimates:draft'] }] },
        }),
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      (input) =>
        run('estimates:draft', async () => {
          if (!prepareEstimate) throw new Error('Review unavailable')
          return { reviewUrl: (await prepareEstimate(grant, input)).reviewUrl }
        }),
    )

  return server
}
