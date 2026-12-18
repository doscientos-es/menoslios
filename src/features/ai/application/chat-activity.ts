import type { UIMessage } from 'ai'
import { z } from 'zod'

import { searchRecordsSchema } from '../domain/chat-tools'

type Part = UIMessage['parts'][number]
type SearchType = z.infer<typeof searchRecordsSchema>['type']

export type ActivityStep = { id: string; label: string }
export type ChatActivityState = {
  /** What the assistant is doing right now, in one short sentence. */
  label: string
  /** A tool call is being prepared or run, as opposed to waiting for the model. */
  inTool: boolean
  /** The reply text has started to arrive. */
  streamingText: boolean
  /** Lookups already finished in this request, kept visible while the assistant carries on. */
  done: ActivityStep[]
}

const searchTopic: Record<SearchType, string> = {
  clientes: 'los clientes',
  presupuestos: 'los presupuestos',
  inventario: 'el inventario',
  catalogo: 'el catálogo',
  trabajos: 'los trabajos',
  proyectos: 'los proyectos',
}

const preparing: Record<string, string> = {
  'tool-proponer_cliente': 'Preparando los datos del cliente…',
  'tool-proponer_edicion_cliente': 'Preparando los cambios del cliente…',
  'tool-proponer_stock': 'Preparando el ajuste de stock…',
  'tool-proponer_materiales': 'Preparando la propuesta del catálogo…',
  'tool-proponer_referencia_catalogo': 'Preparando la propuesta del catálogo…',
  'tool-proponer_precios_catalogo': 'Preparando la propuesta del catálogo…',
  'tool-proponer_edicion_partida': 'Preparando el cambio de la partida…',
  'tool-proponer_partidas': 'Preparando las partidas…',
  'tool-proponer_presupuesto': 'Preparando las partidas…',
  'tool-mostrar_trabajos_por_facturar': 'Abriendo los trabajos por facturar…',
}

const searchOutputSchema = z.object({
  matches: z.array(z.unknown()),
  error: z.string().optional(),
  truncated: z.boolean().optional(),
})

const shorten = (text: string) => (text.length > 40 ? `${text.slice(0, 39)}…` : text)

/** What a lookup is about: «váter» en el catálogo, or just the catalogue when nothing is filtered. */
function searchTarget(input: unknown) {
  const parsed = searchRecordsSchema.safeParse(input)
  if (!parsed.success) return 'los datos'
  const { type, query } = parsed.data
  return query ? `«${shorten(query)}» en ${searchTopic[type]}` : searchTopic[type]
}

function resultCount({ matches, error, truncated }: z.infer<typeof searchOutputSchema>) {
  if (error) return 'no se pudo consultar'
  if (!matches.length) return 'sin resultados'
  if (truncated) return `más de ${matches.length} resultados`
  return matches.length === 1 ? '1 resultado' : `${matches.length} resultados`
}

function finishedStep(part: Part): ActivityStep | null {
  if (part.type !== 'tool-buscar' || part.state !== 'output-available') return null
  const output = searchOutputSchema.safeParse(part.output)
  if (!output.success) return null
  return {
    id: part.toolCallId,
    label: `Consultó ${searchTarget(part.input)} · ${resultCount(output.data)}`,
  }
}

function runningTool(part: Part): string | null {
  if (part.type === 'tool-buscar')
    return part.state === 'output-available' || part.state === 'output-error'
      ? null
      : `Consultando ${searchTarget(part.input)}…`
  if (!(part.type in preparing) || !('state' in part) || part.state !== 'input-streaming')
    return null
  return preparing[part.type] ?? null
}

function attachmentLabel(message: UIMessage | undefined) {
  const files = message?.parts.filter((part) => part.type === 'file') ?? []
  if (files.some((part) => part.mediaType === 'audio/wav')) return 'Procesando el audio…'
  const photos = files.filter((part) => part.mediaType === 'image/jpeg').length
  if (!photos) return null
  return photos === 1 ? 'Analizando la foto…' : `Analizando ${photos} fotos…`
}

/** Describes what the assistant is doing in the current request, from the conversation alone. */
export function chatActivity(messages: readonly UIMessage[]): ChatActivityState {
  const lastUserIndex = messages.map((message) => message.role).lastIndexOf('user')
  const turn = messages.slice(lastUserIndex + 1)
  const latest = messages.at(-1)
  const parts = latest?.role === 'assistant' ? latest.parts : []
  const streamingText = parts.some(
    (part) => part.type === 'text' && part.state === 'streaming' && part.text.length > 0,
  )
  const tool = parts.map(runningTool).find((label) => label !== null)
  const attachments = streamingText ? null : attachmentLabel(messages[lastUserIndex])
  const done = turn
    .filter((message) => message.role === 'assistant')
    .flatMap((message) => message.parts.map(finishedStep).filter((step) => step !== null))
  return {
    label: tool ?? attachments ?? 'Pensando…',
    inTool: tool !== undefined,
    streamingText,
    done,
  }
}
