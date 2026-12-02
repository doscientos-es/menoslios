import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'

import {
  workReviewInputSchema,
  type WorkReviewInput,
} from '../../src/shared/domain/mcp-work-review'

export function registerWorkReviewTool(
  server: McpServer,
  run: (input: WorkReviewInput) => Promise<CallToolResult>,
  oauth: boolean,
) {
  server.registerTool(
    'preparar_trabajo',
    {
      title: 'Preparar trabajo para revisar',
      description:
        'Prepara una propuesta temporal para crear un trabajo en Menos Líos desde texto que el usuario pega, por ejemplo, de WhatsApp. Usa buscar_clientes y pide al usuario que elija si hay dudas. No inventes centro, fechas ni responsables. Resume solo las notas operativas pertinentes: no incluyas teléfonos, conversaciones completas, credenciales ni datos de terceros innecesarios. No crea ni programa trabajos, visita ni envía mensajes. Devuelve un enlace para revisar y confirmar en la app.',
      inputSchema: workReviewInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      ...(oauth && { _meta: { securitySchemes: [{ type: 'oauth2', scopes: ['work:draft'] }] } }),
    },
    run,
  )
}
