import type { UIMessage } from 'ai'

import {
  clientProposalSchema,
  clientSavedOutputSchema,
  normalizedEstimateDraftProposalSchema,
  type ClientProposal,
  type EstimateDraftProposal,
} from '../domain/chat-tools'

export type AutoSave =
  | { kind: 'estimate'; key: string; toolCallId: string; proposal: EstimateDraftProposal }
  | { kind: 'client'; key: string; toolCallId: string; proposal: ClientProposal }

/**
 * Proposals of a finished assistant message that may be saved without a manual step.
 * `handled` holds the keys already attempted, so a message that finishes again is never repeated.
 * Whether saving is allowed (permissions, open editor) is decided by the caller.
 */
export function autoSaveCandidates(message: UIMessage, handled: ReadonlySet<string>): AutoSave[] {
  if (message.role !== 'assistant') return []
  return message.parts.flatMap<AutoSave>((part) => {
    if (part.type === 'tool-proponer_presupuesto') {
      if (part.state !== 'input-available' && part.state !== 'output-available') return []
      const key = `${message.id}:${part.toolCallId}`
      const proposal = normalizedEstimateDraftProposalSchema.safeParse(part.input)
      return !handled.has(key) && proposal.success
        ? [{ kind: 'estimate', key, toolCallId: part.toolCallId, proposal: proposal.data }]
        : []
    }
    if (part.type === 'tool-proponer_cliente') {
      if (part.state !== 'input-available' && part.state !== 'output-available') return []
      const key = part.toolCallId
      const proposal = clientProposalSchema.safeParse(part.input)
      const alreadySaved =
        part.state === 'output-available' && clientSavedOutputSchema.safeParse(part.output).success
      return !handled.has(key) && !alreadySaved && proposal.success
        ? [{ kind: 'client', key, toolCallId: part.toolCallId, proposal: proposal.data }]
        : []
    }
    return []
  })
}
