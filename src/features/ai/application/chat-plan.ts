import type { UIMessage } from 'ai'

import { clientProposalProgressSchema, clientSavedOutputSchema } from '../domain/chat-tools'

export type PlanStatus = 'done' | 'active' | 'pending' | 'undone'
export type PlanStep = { id: string; label: string; status: PlanStatus }

type EstimateState = 'saved' | 'undone' | 'pending'

/**
 * Steps of the current request, derived from what the assistant has really done. It only
 * appears for requests with more than one step, e.g. «crea el cliente y su presupuesto».
 */
export function chatPlan(
  messages: readonly UIMessage[],
  context: {
    estimateState: (key: string) => EstimateState
    undoneClients: ReadonlySet<string>
  },
): PlanStep[] {
  const lastUser = messages.length - 1 - [...messages].reverse().findIndex((m) => m.role === 'user')
  const steps: PlanStep[] = []
  let clientExpectsEstimate = false
  for (const message of messages.slice(lastUser === messages.length ? 0 : lastUser + 1)) {
    if (message.role !== 'assistant') continue
    for (const part of message.parts) {
      if (part.type === 'tool-proponer_cliente') {
        const input = clientProposalProgressSchema.safeParse(part.input)
        const saved = clientSavedOutputSchema.safeParse(part.output)
        const name = input.success ? input.data.name?.trim() : ''
        clientExpectsEstimate = input.success && input.data.continuar === true
        steps.push({
          id: part.toolCallId,
          label: name ? `Cliente: ${name}` : 'Cliente',
          status: saved.success
            ? context.undoneClients.has(saved.data.clientId)
              ? 'undone'
              : 'done'
            : 'active',
        })
      } else if (part.type === 'tool-proponer_presupuesto') {
        clientExpectsEstimate = false
        const state = context.estimateState(`${message.id}:${part.toolCallId}`)
        steps.push({
          id: part.toolCallId,
          label: 'Presupuesto',
          status: state === 'saved' ? 'done' : state === 'undone' ? 'undone' : 'active',
        })
      }
    }
  }
  if (clientExpectsEstimate) steps.push({ id: 'estimate', label: 'Presupuesto', status: 'pending' })
  if (steps.length < 2) return []
  const finished = steps.every((step) => step.status === 'done')
  return [...steps, { id: 'review', label: 'Revisar', status: finished ? 'active' : 'pending' }]
}
