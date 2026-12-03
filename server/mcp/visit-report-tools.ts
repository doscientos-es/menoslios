import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'

import { mcpVisitReportScope } from '../../src/shared/domain/mcp-visit-report'
import type { MenosLiosMcpGrant } from './menoslios-mcp'
import { visitReportStageInput, type McpVisitReportOperations } from './visit-report-review'

export function registerVisitReportTools(
  server: McpServer,
  grant: MenosLiosMcpGrant,
  operations: McpVisitReportOperations | undefined,
  run: (
    scope: typeof mcpVisitReportScope,
    operation: () => Promise<Record<string, unknown>>,
  ) => Promise<CallToolResult>,
  declaresOAuth: boolean,
) {
  const metadata = declaresOAuth
    ? { _meta: { securitySchemes: [{ type: 'oauth2', scopes: [mcpVisitReportScope] }] } }
    : {}
  const annotations = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  }
  server.registerTool(
    'buscar_visitas_para_parte',
    {
      title: 'Buscar visitas para preparar un parte',
      description:
        'Busca hasta diez visitas abiertas en las que puedes preparar un parte, por fecha local. Si hay varias, deja que el usuario elija antes de preparar el borrador. No modifica datos.',
      inputSchema: { day: z.string().date() },
      annotations,
      ...metadata,
    },
    ({ day }) =>
      run(mcpVisitReportScope, async () => {
        if (!operations) throw new Error('Visit reports unavailable')
        return operations.listEligibleVisits(grant, day)
      }),
  )
  // Zod v3 wraps a refined object in ZodEffects. Keep this explicit shape for the MCP SDK.
  server.registerTool(
    'preparar_parte_visita',
    {
      title: 'Preparar borrador de parte de visita',
      description:
        'Organiza en cinco campos una nota escrita o transcripción ya disponible en ChatGPT y entrega un enlace temporal para revisarla en Menos Líos. Usa un visitId confirmado de buscar_visitas_para_parte. Solo resume hechos del usuario: deja en blanco lo no indicado, nunca inventes tiempos o materiales, ni incluyas datos de contacto. No acepta audio, archivos ni transcripción sin resumir. No guarda, envía ni cierra el parte o la visita.',
      inputSchema: visitReportStageInput.innerType().shape,
      annotations: { ...annotations, readOnlyHint: false, idempotentHint: false },
      ...metadata,
    },
    (input) =>
      run(mcpVisitReportScope, async () => {
        if (!operations) throw new Error('Visit reports unavailable')
        return operations.prepareVisitReport(grant, input)
      }),
  )
}
