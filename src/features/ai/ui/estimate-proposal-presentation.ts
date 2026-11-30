import type { UIMessage } from 'ai'

import { estimateDraftProposalSchema } from '../domain/chat-tools'
import { estimateSuggestionSchema } from '../domain/suggestions'

function routineKey(text: string) {
  return text
    .toLocaleLowerCase('es')
    .trim()
    .replace(/[.!]+$/u, '')
    .replace(/\s+/gu, ' ')
}

const routineCopy = new Set([
  'aquí tienes la propuesta',
  'aquí tienes una propuesta de presupuesto',
  'he preparado la propuesta',
  'he preparado una propuesta de presupuesto',
  'he preparado un borrador',
  'propuesta',
  'propuesta de presupuesto',
  'revisa esta propuesta',
  'revisa el borrador antes de guardar',
])

/** Only fixed ceremonial copy is redundant. Never infer that a question or caveat is redundant. */
export function isRoutineEstimateProposalText(text: string) {
  return routineCopy.has(routineKey(text))
}

export function visibleProposalNotes(message: UIMessage): readonly string[] {
  if (message.role !== 'assistant') return []
  return message.parts.flatMap((part) => {
    if (
      (part.type !== 'tool-proponer_presupuesto' && part.type !== 'tool-proponer_partidas') ||
      (part.state !== 'input-available' && part.state !== 'output-available')
    )
      return []
    if (part.type === 'tool-proponer_presupuesto') {
      const parsed = estimateDraftProposalSchema.safeParse(part.input)
      return parsed.success ? [parsed.data.suggestion.message.trim()] : []
    }
    const parsed = estimateSuggestionSchema.safeParse(part.input)
    return parsed.success ? [parsed.data.message.trim()] : []
  })
}

export function repeatsEstimateProposal(text: string, proposalNotes: readonly string[]) {
  // Retain links and Markdown from a reply even when the displayed plain-text note is identical.
  if (!proposalNotes.length) return false
  return (
    isRoutineEstimateProposalText(text) ||
    (!/https?:\/\/|[\x60*_]/iu.test(text) && proposalNotes.includes(text.trim()))
  )
}
