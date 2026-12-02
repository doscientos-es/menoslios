import type { UIMessage } from 'ai'

import type { Client, Estimate } from '@/shared/domain/types'

import { applyChatTranscripts } from '../domain/chat-transcript'
import { chatContextWindow } from './chat-context-window'
import { screenFocus } from './screen-focus'

/** The estimate open in the editor, trimmed to what the model needs and the server accepts. */
export function estimateContext(estimate: Estimate | undefined, clients: readonly Client[]) {
  if (!estimate) return null
  return {
    id: estimate.id,
    title: estimate.title.slice(0, 200),
    number: estimate.number.slice(0, 100),
    clientName:
      clients.find((client) => client.id === estimate.clientId)?.name.slice(0, 200) ?? null,
    lines: estimate.lines.slice(0, 10).map((line) => ({
      id: line.id,
      description: line.description.slice(0, 200),
      quantity: line.quantity,
      unit: line.unit,
      unitPriceCents: line.unitPriceCents,
    })),
    moreLines: estimate.lines.length > 10,
  }
}

/**
 * Body of a chat request: the bounded conversation, the open estimate and the open screen.
 * Pure, so what leaves the browser can be checked without rendering the panel.
 */
export function chatRequestBody({
  tenantId,
  messages,
  dismissed,
  transcripts,
  completed,
  pathname,
  data,
  estimate,
}: {
  tenantId: string
  messages: UIMessage[]
  dismissed: ReadonlySet<string>
  transcripts: ReadonlyMap<string, string>
  completed: ReadonlySet<string>
  pathname: string | null
  data: { clients: readonly Client[]; estimates: readonly Estimate[] }
  estimate: Estimate | undefined
}) {
  const bounded = chatContextWindow(
    applyChatTranscripts(
      messages.filter((message) => !dismissed.has(message.id)),
      transcripts,
    ),
    completed,
  )
  const focus = pathname === null ? null : screenFocus(pathname, data, tenantId)
  return {
    tenantId,
    messages: bounded,
    context: estimateContext(estimate, data.clients),
    ...(focus ? { focus } : {}),
  }
}
