import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

import {
  estimateDraftProposalSchema,
  type EstimateDraftProposal,
} from '../../src/features/ai/domain/chat-tools'
import type { mcpVisitReportScope } from '../../src/shared/domain/mcp-visit-report'
import type { WorkReviewInput } from '../../src/shared/domain/mcp-work-review'
import { createClientInput, updateClientInput, type ClientWrites } from './client-write'
import type { dayOperations } from './day'
import {
  createEstimateInput,
  editLineInput,
  updateEstimateInput,
  type EstimateWrites,
} from './estimate-write'
import type { McpVisitReportOperations } from './visit-report-review'
import { registerVisitReportTools } from './visit-report-tools'
import { registerWorkReviewTool } from './work-review-tool'

export type MenosLiosMcpScope =
  | 'clients:read'
  | 'clients:write'
  | 'agenda:read'
  | 'estimates:draft'
  | 'estimates:write'
  | 'office:read'
  | 'projects:read'
  | 'profitability:read'
  | 'work:draft'
  | typeof mcpVisitReportScope
  | 'billing:read'
  | 'visits:day'
  | 'visits:write'

/** Resolved server-side from an authenticated, company-specific grant, never from tool input. */
export type MenosLiosMcpGrant = Readonly<{
  userId: string
  companyId: string
  scopes: readonly MenosLiosMcpScope[]
}>

const clientOrder = ['name', 'newest'] as const
const maxClientPage = 10000
const maxClientPageSize = 50
const clientSearchInput = {
  query: z.string().trim().max(100).default(''),
  page: z.number().int().min(0).max(maxClientPage).default(0),
  order: z.enum(clientOrder).default('name'),
  pageSize: z.number().int().min(1).max(maxClientPageSize).default(maxClientPageSize),
}
type ClientSearch = z.output<z.ZodObject<typeof clientSearchInput>>
type ClientMatch = { id: string; name: string; created_at: string }
type AgendaEntry = { title: string; startsAt: string; endsAt: string }
const agendaPeriodInput = z.object({
  from: z.string().date(),
  to: z.string().date(),
  page: z.number().int().min(0).max(10000).default(0),
})
type AgendaPeriod = z.output<typeof agendaPeriodInput>
type AgendaPeriodEntry = AgendaEntry & {
  id: string
  clientName: string
  locationName: string
  status: string
}
type ClientSummary = {
  id: string
  name: string
  createdAt: string
  url: string
  locations: { id: string; name: string; city: string }[]
  hasMoreLocations: boolean
}

type DraftReview = { reviewUrl: string }

export const officeEstimateStatuses = ['draft', 'sent', 'accepted', 'rejected'] as const
export const officeWorkStatuses = [
  'ready',
  'scheduled',
  'in_progress',
  'completed',
  'canceled',
] as const

// PostgREST also interprets asterisks as wildcards; this search takes literal user terms.
const officeQuery = z
  .string()
  .trim()
  .min(2)
  .max(100)
  .refine((value) => !value.includes('*'))
const officeEstimateInput = z
  .object({
    query: officeQuery.optional(),
    status: z.enum(officeEstimateStatuses).optional(),
    clientId: z.string().uuid().optional(),
    page: z.number().int().min(0).max(10000).optional(),
  })
  .strict()
const officeWorkInput = z
  .object({
    query: officeQuery.optional(),
    status: z.enum(officeWorkStatuses).optional(),
    clientId: z.string().uuid().optional(),
  })
  .strict()

type Bounded = { truncated: boolean }
type CatalogMatch = {
  id: string
  reference: string | null
  name: string
  unit: string
}
export type MenosLiosOfficeReads = {
  listProjects(
    grant: MenosLiosMcpGrant,
    query?: string,
  ): Promise<
    Bounded & {
      projects: readonly {
        id: string
        title: string
        number: string
        clientName: string
        status: string
        url: string
      }[]
    }
  >
  projectProfitability(
    grant: MenosLiosMcpGrant,
    projectId: string,
  ): Promise<Record<string, unknown>>
  searchEstimates(
    grant: MenosLiosMcpGrant,
    input: z.infer<typeof officeEstimateInput>,
  ): Promise<
    Bounded & {
      nextPage: number | null
      estimates: readonly {
        id: string
        number: string | null
        title: string
        status: (typeof officeEstimateStatuses)[number]
        validUntil: string | null
        totalCents: number | null
        url: string
      }[]
    }
  >
  searchCatalog(
    grant: MenosLiosMcpGrant,
    query: string,
  ): Promise<
    Bounded & {
      items: readonly (CatalogMatch & {
        kind: 'material' | 'labor' | 'other'
        unitPriceCents: number | null
      })[]
    }
  >
  searchInventory(
    grant: MenosLiosMcpGrant,
    query: string,
  ): Promise<Bounded & { items: readonly (CatalogMatch & { stock: number | null })[] }>
  listWork(
    grant: MenosLiosMcpGrant,
    input: z.infer<typeof officeWorkInput>,
  ): Promise<
    Bounded & {
      work: readonly {
        id: string
        title: string
        status: (typeof officeWorkStatuses)[number]
        url: string
      }[]
    }
  >
}

/** Adapters must recheck current membership and operation permissions on every call. */
export type MenosLiosMcpOperations = {
  searchClients(grant: MenosLiosMcpGrant, input: ClientSearch): Promise<readonly ClientMatch[]>
  listAgenda(grant: MenosLiosMcpGrant, day: string): Promise<readonly AgendaEntry[]>
  clientSummary?(grant: MenosLiosMcpGrant, id: string): Promise<ClientSummary | null>
  listAgendaPeriod?(
    grant: MenosLiosMcpGrant,
    input: AgendaPeriod,
  ): Promise<readonly AgendaPeriodEntry[]>
  clientWrites?: ClientWrites
  estimateWrites?: EstimateWrites
  officeReads?: MenosLiosOfficeReads
  billingQueue?: (
    grant: MenosLiosMcpGrant,
    page: number,
    workId?: string,
  ) => Promise<Record<string, unknown>>
  day?: ReturnType<typeof dayOperations>
  visitReports?: McpVisitReportOperations
  prepareEstimate?(grant: MenosLiosMcpGrant, input: EstimateDraftProposal): Promise<DraftReview>
  prepareWork?(grant: MenosLiosMcpGrant, input: WorkReviewInput): Promise<DraftReview>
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
  authorization?: {
    challenge: string
    requireOAuth: boolean
    discoverEstimateReview?: boolean
    discoverWorkReview?: boolean
    discoverOfficeReads?: boolean
    discoverClientWrites?: boolean
    discoverEstimateWrites?: boolean
    discoverVisitReportReview?: boolean
  },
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
      if ((scope === 'office:read' || scope === 'work:draft') && authorization) {
        return {
          isError: true,
          content: [
            {
              type: 'text' as const,
              text:
                scope === 'work:draft'
                  ? 'Vuelve a conectar Menos Líos para autorizar propuestas de trabajo.'
                  : 'Vuelve a conectar Menos Líos para autorizar las consultas de oficina.',
            },
          ],
          _meta: { 'mcp/www_authenticate': [authorization.challenge] },
        }
      }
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
      title: 'Listar o buscar clientes',
      description:
        'Busca clientes por nombre o lista los de la empresa conectada. Para el último cliente dado de alta usa order="newest" y pageSize=1; para varios recientes aumenta pageSize. Devuelve la fecha de alta, no datos de contacto. Si necesitas más resultados, usa nextPage manteniendo el mismo filtro, orden y tamaño.',
      inputSchema: clientSearchInput,
      annotations: readOnly,
      ...(authorization && {
        _meta: { securitySchemes: [{ type: 'oauth2', scopes: ['clients:read'] }] },
      }),
    },
    (input) =>
      run('clients:read', async () => {
        const rows = await operations.searchClients(grant, input)
        return {
          clients: rows
            .slice(0, input.pageSize)
            .map(({ id, name, created_at }) => ({ id, name, createdAt: created_at })),
          nextPage:
            rows.length > input.pageSize && input.page < maxClientPage ? input.page + 1 : null,
        }
      }),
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

  const clientSummary = operations.clientSummary?.bind(operations)
  if (clientSummary) {
    server.registerTool(
      'ver_ficha_cliente',
      {
        title: 'Ver ficha operativa de un cliente',
        description:
          'Obtiene el nombre, fecha de alta, centros activos (nombre y localidad) y enlace a la ficha del cliente. Identifícalo antes con buscar_clientes. Nunca incluye correo, teléfono, dirección exacta ni datos fiscales.',
        inputSchema: { clientId: z.string().uuid() },
        annotations: readOnly,
        ...(authorization && {
          _meta: { securitySchemes: [{ type: 'oauth2', scopes: ['clients:read'] }] },
        }),
      },
      ({ clientId }) =>
        run('clients:read', async () => ({ client: await clientSummary(grant, clientId) })),
    )
  }

  const listAgendaPeriod = operations.listAgendaPeriod?.bind(operations)
  if (listAgendaPeriod) {
    server.registerTool(
      'consultar_agenda_periodo',
      {
        title: 'Consultar agenda por fechas',
        description:
          'Lista visitas de oficina en un rango de fechas locales inclusivo de hasta 31 días. Devuelve visita, cliente, centro, horario y estado, sin notas o datos de contacto. Si nextPage está presente, consulta esa página para comprobar si quedan visitas.',
        inputSchema: agendaPeriodInput.shape,
        annotations: readOnly,
        ...(authorization && {
          _meta: { securitySchemes: [{ type: 'oauth2', scopes: ['agenda:read'] }] },
        }),
      },
      (input) =>
        run('agenda:read', async () => {
          const duration = Date.parse(input.to) - Date.parse(input.from)
          if (duration < 0 || duration >= 31 * 86400000) {
            throw new Error('Invalid agenda range')
          }
          const entries = await listAgendaPeriod(grant, input)
          return {
            entries,
            nextPage: entries.length === 50 && input.page < 10000 ? input.page + 1 : null,
          }
        }),
    )
  }

  const writes = operations.clientWrites
  if (writes || authorization?.discoverClientWrites) {
    const metadata = authorization
      ? { _meta: { securitySchemes: [{ type: 'oauth2', scopes: ['clients:write'] }] } }
      : {}
    const annotations = {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    }
    server.registerTool(
      'crear_cliente',
      {
        title: 'Crear cliente',
        description:
          'Crea un cliente en la empresa conectada. Comprueba antes con buscar_clientes si ya existe; no inventes datos y usa cadenas vacías para datos no facilitados. Usa un UUID estable por creación para reintentos.',
        inputSchema: createClientInput,
        annotations,
        ...metadata,
      },
      (input) =>
        run('clients:write', async () => {
          if (!writes) throw new Error('Writes unavailable')
          return writes.create(grant, input)
        }),
    )
    server.registerTool(
      'modificar_cliente',
      {
        title: 'Modificar cliente',
        description:
          'Modifica únicamente los campos indicados de un cliente activo. Identifica el cliente con buscar_clientes y no inventes datos.',
        inputSchema: updateClientInput,
        annotations: { ...annotations, destructiveHint: true },
        ...metadata,
      },
      (input) =>
        run('clients:write', async () => {
          if (!writes) throw new Error('Writes unavailable')
          return writes.update(grant, input)
        }),
    )
  }

  const estimateWrites = operations.estimateWrites
  if (estimateWrites || authorization?.discoverEstimateWrites) {
    const metadata = authorization
      ? { _meta: { securitySchemes: [{ type: 'oauth2', scopes: ['estimates:write'] }] } }
      : {}
    const annotations = {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    }
    server.registerTool(
      'ver_detalle_presupuesto',
      {
        title: 'Ver detalle de presupuesto',
        description:
          'Consulta las partidas de un presupuesto e identifica sus partidas antes de modificarlas.',
        inputSchema: z.object({ estimateId: z.string().uuid() }).strict(),
        annotations: readOnly,
        ...metadata,
      },
      ({ estimateId }) =>
        run('estimates:write', async () => {
          if (!estimateWrites) throw new Error('Writes unavailable')
          return estimateWrites.detail(grant, estimateId)
        }),
    )
    server.registerTool(
      'modificar_partida_presupuesto',
      {
        title: 'Modificar partida de presupuesto',
        description:
          'Modifica los campos indicados de una partida de un presupuesto en borrador. Usa ver_detalle_presupuesto para identificarla. No inventes precios.',
        inputSchema: editLineInput,
        annotations: { ...annotations, destructiveHint: true },
        ...metadata,
      },
      (input) =>
        run('estimates:write', async () => {
          if (!estimateWrites) throw new Error('Writes unavailable')
          return estimateWrites.updateLine(grant, input)
        }),
    )
    server.registerTool(
      'crear_presupuesto',
      {
        title: 'Crear presupuesto',
        description:
          'Crea un presupuesto de trabajo en borrador, sin enviarlo. Necesita cliente, fecha de validez, IVA y al menos una partida con precio conocido; no inventes importes ni selecciones clientes ambiguos. Usa un UUID estable para reintentos.',
        inputSchema: createEstimateInput,
        annotations,
        ...metadata,
      },
      (input) =>
        run('estimates:write', async () => {
          if (!estimateWrites) throw new Error('Writes unavailable')
          return estimateWrites.create(grant, input)
        }),
    )
    server.registerTool(
      'modificar_presupuesto',
      {
        title: 'Modificar presupuesto',
        description:
          'Modifica el título, la fecha de validez, el IVA o las cláusulas de un presupuesto en borrador. No modifica partidas ni documentos publicados.',
        inputSchema: updateEstimateInput,
        annotations: { ...annotations, destructiveHint: true },
        ...metadata,
      },
      (input) =>
        run('estimates:write', async () => {
          if (!estimateWrites) throw new Error('Writes unavailable')
          return estimateWrites.update(grant, input)
        }),
    )
  }

  const office = operations.officeReads
  if (authorization ? authorization.discoverOfficeReads : office) {
    const metadata = authorization
      ? { _meta: { securitySchemes: [{ type: 'oauth2', scopes: ['office:read'] }] } }
      : {}
    const reads = office ?? {
      async searchEstimates() {
        throw new Error('Unauthorized')
      },
      async searchCatalog() {
        throw new Error('Unauthorized')
      },
      async searchInventory() {
        throw new Error('Unauthorized')
      },
      async listWork() {
        throw new Error('Unauthorized')
      },
      async listProjects() {
        throw new Error('Unauthorized')
      },
      async projectProfitability() {
        throw new Error('Unauthorized')
      },
    }
    server.registerTool(
      'buscar_presupuestos',
      {
        title: 'Listar o buscar presupuestos',
        description:
          'Lista presupuestos de la empresa sin necesidad de buscar, o filtra por título, número, estado o cliente. Devuelve hasta 50 por página; si nextPage no es null, continúa con esa página. El total en céntimos es null si no se puede calcular de forma fiable.',
        inputSchema: officeEstimateInput,
        annotations: readOnly,
        ...metadata,
      },
      (input) => run('office:read', () => reads.searchEstimates(grant, input)),
    )
    server.registerTool(
      'buscar_proyectos',
      {
        title: 'Buscar proyectos',
        description:
          'Busca proyectos aceptados de la empresa por título. Devuelve hasta diez proyectos.',
        inputSchema: z.object({ query: officeQuery.optional() }).strict(),
        annotations: readOnly,
        ...(authorization && {
          _meta: { securitySchemes: [{ type: 'oauth2', scopes: ['projects:read'] }] },
        }),
      },
      ({ query }) => run('projects:read', () => reads.listProjects(grant, query)),
    )
    server.registerTool(
      'consultar_rentabilidad_proyecto',
      {
        title: 'Consultar rentabilidad de un proyecto',
        description:
          'Consulta facturación neta, costes y margen del proyecto usando los cálculos de Menos Líos. Los importes están en céntimos; el margen puede ser provisional. Usa el identificador de buscar_proyectos.',
        inputSchema: z.object({ projectId: z.string().uuid() }).strict(),
        annotations: readOnly,
        ...(authorization && {
          _meta: { securitySchemes: [{ type: 'oauth2', scopes: ['profitability:read'] }] },
        }),
      },
      ({ projectId }) =>
        run('profitability:read', () => reads.projectProfitability(grant, projectId)),
    )
    server.registerTool(
      'buscar_catalogo',
      {
        title: 'Buscar en el catálogo',
        description:
          'Busca productos y servicios del catálogo por nombre, referencia o categoría. El precio unitario se devuelve en céntimos de euro; null significa sin precio, no cero. Para existencias usa consultar_stock.',
        inputSchema: z.object({ query: officeQuery }).strict(),
        annotations: readOnly,
        ...metadata,
      },
      ({ query }) => run('office:read', () => reads.searchCatalog(grant, query)),
    )
    server.registerTool(
      'consultar_stock',
      {
        title: 'Consultar existencias',
        description:
          'Consulta las existencias registradas de materiales por nombre, referencia o categoría. Null significa sin inventario registrado. Requiere acceso al módulo de compras.',
        inputSchema: z.object({ query: officeQuery }).strict(),
        annotations: readOnly,
        ...metadata,
      },
      ({ query }) => run('office:read', () => reads.searchInventory(grant, query)),
    )
    server.registerTool(
      'consultar_trabajos',
      {
        title: 'Consultar trabajos',
        description:
          'Consulta trabajos recientes por título, estado o identificador de cliente. Para visitas de un día concreto usa consultar_agenda.',
        inputSchema: officeWorkInput,
        annotations: readOnly,
        ...metadata,
      },
      (input) => run('office:read', () => reads.listWork(grant, input)),
    )
  }

  if (operations.billingQueue || authorization?.discoverOfficeReads) {
    server.registerTool(
      'consultar_trabajos_por_facturar',
      {
        title: 'Consultar trabajos pendientes de facturación',
        description:
          'Misma cola que Lía. Examina hasta 200 trabajos terminados recientes, de 20 en 20 por prioridad, o un workId concreto. Indica bloqueos y borradores en céntimos. Si summary.truncated es true, el resumen es parcial. No prepara ni emite facturas.',
        inputSchema: {
          page: z.number().int().min(0).max(9).default(0),
          workId: z.string().uuid().optional(),
        },
        annotations: readOnly,
        ...(authorization
          ? { _meta: { securitySchemes: [{ type: 'oauth2', scopes: ['billing:read'] }] } }
          : {}),
      },
      (input) =>
        run('billing:read', async () => {
          if (!operations.billingQueue) throw Error('Unavailable')
          return operations.billingQueue(grant, input.page, input.workId)
        }),
    )
  }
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

  const prepareWork = operations.prepareWork?.bind(operations)
  if (prepareWork || authorization?.discoverWorkReview) {
    registerWorkReviewTool(
      server,
      (input) =>
        run('work:draft', async () => {
          if (!prepareWork) throw new Error('Review unavailable')
          return { reviewUrl: (await prepareWork(grant, input)).reviewUrl }
        }),
      Boolean(authorization),
    )
  }

  if (operations.visitReports || authorization?.discoverVisitReportReview) {
    registerVisitReportTools(
      server,
      grant,
      operations.visitReports,
      run,
      Boolean(authorization),
      operations.day,
    )
  }
  return server
}
