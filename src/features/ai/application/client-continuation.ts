import type { UIMessage } from 'ai'

import { clientCreateToolSchema, clientSavedOutputSchema } from '../domain/chat-tools'

/** Resume only the still-current request that produced this confirmed client. */
export function confirmClientProposal(
  messages: UIMessage[],
  proposal: { id: string; clientId: string },
) {
  const output = clientSavedOutputSchema.safeParse({
    estado: 'cliente_guardado',
    clientId: proposal.clientId,
  })
  if (!output.success) return null
  const lastUser =
    messages.length - 1 - [...messages].reverse().findIndex((message) => message.role === 'user')
  if (lastUser === messages.length) return null
  if (lastUser < 0) return null
  let shouldContinue = false
  let found = false
  const updated = messages.map((message, index) => {
    if (index <= lastUser || message.role !== 'assistant') return message
    return {
      ...message,
      parts: message.parts.map((part) => {
        if (
          part.type !== 'tool-proponer_cliente' ||
          part.toolCallId !== proposal.id ||
          part.state !== 'output-available' ||
          clientSavedOutputSchema.safeParse(part.output).success
        )
          return part
        const input = clientCreateToolSchema.safeParse(part.input)
        if (!input.success) return part
        found = true
        shouldContinue = input.data.continuar !== false
        return { ...part, output: output.data }
      }),
    }
  })
  return found ? { messages: updated, shouldContinue } : null
}
