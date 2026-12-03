import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'

import { confirmClientProposal, resumedAfterClient } from './client-continuation'

const clientId = '53dc7a50-4448-487b-ad1b-2d27cfdb8a22'
const proposal = { id: 'proposal', clientId }
const client = { name: 'Alberto', phone: '65535422', taxId: null, email: null, address: null }

function messages(continuar?: boolean): UIMessage[] {
  return [
    {
      id: 'user',
      role: 'user',
      parts: [{ type: 'text', text: 'Crea Alberto y un presupuesto de 140 €' }],
    },
    {
      id: 'assistant',
      role: 'assistant',
      parts: [
        {
          type: 'tool-proponer_cliente',
          toolCallId: 'proposal',
          state: 'output-available',
          input: { ...client, ...(continuar === undefined ? {} : { continuar }) },
          output: { estado: 'Propuesta pendiente' },
        },
      ],
    },
  ]
}

describe('petición retomada tras crear un cliente', () => {
  it('solo es true cuando el cliente se guardó y había una tarea pendiente', () => {
    const pending = messages(true)
    expect(resumedAfterClient(pending)).toBe(false)
    const saved = confirmClientProposal(pending, proposal)?.messages ?? []
    expect(resumedAfterClient(saved)).toBe(true)
    expect(
      resumedAfterClient(confirmClientProposal(messages(false), proposal)?.messages ?? []),
    ).toBe(false)
  })

  it('no arrastra una petición anterior ni falla sin mensajes', () => {
    const saved = confirmClientProposal(messages(true), proposal)?.messages ?? []
    const next: UIMessage = { id: 'next', role: 'user', parts: [{ type: 'text', text: 'Otra' }] }
    expect(resumedAfterClient([...saved, next])).toBe(false)
    expect(resumedAfterClient([])).toBe(false)
  })
})

describe('continuación tras crear un cliente', () => {
  it('conserva la petición original y confirma el id real antes de continuar', () => {
    const original = messages(true)
    const result = confirmClientProposal(original, proposal)
    expect(result?.shouldContinue).toBe(true)
    expect(result?.messages[0]).toEqual(original[0])
    expect(result?.messages[1]?.parts[0]).toMatchObject({
      output: { estado: 'cliente_guardado', clientId },
    })
    expect(original[1]?.parts[0]).toMatchObject({ output: { estado: 'Propuesta pendiente' } })
    expect(confirmClientProposal(result?.messages ?? [], proposal)).toBeNull()
  })

  it('no continúa si la propuesta solo pedía crear el cliente', () => {
    expect(confirmClientProposal(messages(false), proposal)?.shouldContinue).toBe(false)
    expect(confirmClientProposal(messages(), proposal)?.shouldContinue).toBe(true)
  })

  it('no reanuda una propuesta antigua, desconocida o sin id válido', () => {
    const old = [
      ...messages(true),
      { id: 'new', role: 'user', parts: [{ type: 'text', text: 'Otra cosa' }] },
    ] as UIMessage[]
    expect(confirmClientProposal(old, proposal)).toBeNull()
    expect(confirmClientProposal(messages(), { ...proposal, id: 'other' })).toBeNull()
    expect(confirmClientProposal(messages(), { ...proposal, clientId: 'invalid' })).toBeNull()
    expect(confirmClientProposal([], proposal)).toBeNull()
  })
})
