import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'

import { chatPlan } from './chat-plan'

const clientId = '53dc7a50-4448-487b-ad1b-2d27cfdb8a22'
const user: UIMessage = { id: 'u', role: 'user', parts: [{ type: 'text', text: 'Crea Alberto' }] }
const client = (output: unknown, continuar = true): UIMessage['parts'][number] =>
  ({
    type: 'tool-proponer_cliente',
    toolCallId: 'client',
    state: 'output-available',
    input: { name: 'Alberto', phone: null, taxId: null, email: null, address: null, continuar },
    output,
  }) as never
const estimate: UIMessage['parts'][number] = {
  type: 'tool-proponer_presupuesto',
  toolCallId: 'estimate',
  state: 'output-available',
  input: {},
  output: {},
} as never
const assistant = (...parts: UIMessage['parts']): UIMessage => ({
  id: 'a',
  role: 'assistant',
  parts,
})
const context = (state: 'saved' | 'undone' | 'pending', undone: string[] = []) => ({
  estimateState: () => state,
  undoneClients: new Set(undone),
})
const saved = { estado: 'cliente_guardado', clientId }

describe('plan visible de la petición', () => {
  it('no aparece para una petición de un solo paso', () => {
    expect(chatPlan([user, assistant(client(saved, false))], context('pending'))).toEqual([])
    expect(chatPlan([user, assistant(estimate)], context('saved'))).toEqual([])
  })

  it('anuncia el presupuesto pendiente mientras se crea el cliente', () => {
    const steps = chatPlan([user, assistant(client({ estado: 'pendiente' }))], context('pending'))
    expect(steps.map(({ label, status }) => [label, status])).toEqual([
      ['Cliente: Alberto', 'active'],
      ['Presupuesto', 'pending'],
      ['Revisar', 'pending'],
    ])
  })

  it('marca cada paso hecho y deja «Revisar» activo al terminar', () => {
    const steps = chatPlan([user, assistant(client(saved), estimate)], context('saved'))
    expect(steps.map(({ status }) => status)).toEqual(['done', 'done', 'active'])
  })

  it('refleja los pasos deshechos y no ofrece revisar', () => {
    const steps = chatPlan(
      [user, assistant(client(saved), estimate)],
      context('undone', [clientId]),
    )
    expect(steps.map(({ status }) => status)).toEqual(['undone', 'undone', 'pending'])
  })

  it('ignora lo que pasó en peticiones anteriores', () => {
    const old = [user, assistant(client(saved), estimate)]
    const next: UIMessage = { id: 'u2', role: 'user', parts: [{ type: 'text', text: 'Otra cosa' }] }
    expect(chatPlan([...old, next], context('saved'))).toEqual([])
  })
})
