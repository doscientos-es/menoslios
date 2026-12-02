import type { UIMessage } from 'ai'
import { expect, it } from 'vitest'

import { chatHistoryForProvider } from './chat-provider'

it('communicates a confirmed client id without treating other proposals as saved', () => {
  const clientId = '53dc7a50-4448-487b-ad1b-2d27cfdb8a22'
  const proposal = {
    type: 'tool-proponer_cliente',
    toolCallId: 'client',
    state: 'output-available',
    input: { name: 'Alberto', phone: null, taxId: null, email: null, address: null },
    output: { estado: 'cliente_guardado', clientId },
  } as const
  const message: UIMessage = { id: 'a', role: 'assistant', parts: [proposal] }
  const confirmed = chatHistoryForProvider([message])[0]?.parts[0]
  expect(confirmed).toMatchObject({ type: 'text' })
  if (confirmed?.type !== 'text') throw new Error('Expected a text summary')
  expect(confirmed.text).toContain(clientId)
  expect(confirmed.text).toContain('verifica su id con buscar')

  const pending = chatHistoryForProvider([
    {
      ...message,
      parts: [{ ...proposal, output: { estado: 'pendiente' } }],
    },
  ])[0]?.parts[0]
  expect(pending).toMatchObject({ type: 'text' })
  if (pending?.type !== 'text') throw new Error('Expected a text summary')
  expect(pending.text).toContain('no acredita cambios guardados')
})
