import type { UIMessage } from 'ai'

import { normalizedEstimateDraftProposalSchema } from '../domain/chat-tools'

const draftSaveCommands = new Set([
  'guardalo',
  'guardar borrador',
  'guarda el borrador',
  'guarda este borrador',
  'guarda el presupuesto como borrador',
  'guarda este presupuesto como borrador',
  "desa'l",
  "desa l'esborrany",
  'desar esborrany',
])

const sendReviewCommands = new Set([
  'envialo',
  'enviar al cliente',
  'envia al cliente',
  'envialo al cliente',
  'envia el presupuesto',
  'envia el presupuesto al cliente',
  'envia este presupuesto al cliente',
  "envia'l",
])

/** Only complete commands explicitly submitted in the composer, not model text or attachments. */
export function typedEstimateCommand(text: string): 'save' | 'review-email' | null {
  const normalized = text
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replaceAll('’', "'")
    .replace(/^¡|[!.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (draftSaveCommands.has(normalized)) return 'save'
  if (sendReviewCommands.has(normalized)) return 'review-email'
  return null
}

/** A pronoun never selects an older or one of several different pending write proposals. */
export function latestEstimateProposal(messages: readonly UIMessage[]) {
  const latest = messages.at(-1)
  if (latest?.role !== 'assistant') return null

  let lastUser = messages.length - 1
  while (lastUser >= 0 && messages[lastUser]?.role !== 'user') lastUser--
  if (lastUser < 0) return null
  const parts = messages
    .slice(lastUser + 1)
    .filter((message) => message.role === 'assistant')
    .flatMap((message) => message.parts.filter((part) => part.type.startsWith('tool-proponer_')))
  const [part] = parts
  if (
    parts.length !== 1 ||
    part?.type !== 'tool-proponer_presupuesto' ||
    part.state !== 'output-available' ||
    !latest.parts.includes(part)
  )
    return null

  const parsed = normalizedEstimateDraftProposalSchema.safeParse(part.input)
  return parsed.success
    ? {
        key: `${latest.id}:${part.toolCallId}`,
        toolCallId: part.toolCallId,
        proposal: parsed.data,
      }
    : null
}
