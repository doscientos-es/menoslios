import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'

import { autoSaveCandidates } from './assistant-autosave'

const clientId = '53dc7a50-4448-487b-ad1b-2d27cfdb8a22'
const client = { name: 'Alberto', phone: null, taxId: null, email: null, address: null }
const estimate = {
  title: 'Reforma',
  clientId,
  suggestion: { message: 'Propuesta', lines: [] },
}
const message = (...parts: unknown[]): UIMessage =>
  ({ id: 'm', role: 'assistant', parts }) as unknown as UIMessage
const tool = (type: string, input: unknown, state = 'output-available', output: unknown = {}) => ({
  type,
  toolCallId: 'call',
  state,
  input,
  output,
})

describe('propuestas que Lía puede guardar sola', () => {
  it('propone un presupuesto y un cliente completos, con clave estable', () => {
    const result = autoSaveCandidates(
      message(tool('tool-proponer_presupuesto', estimate), tool('tool-proponer_cliente', client)),
      new Set(),
    )
    expect(result.map(({ kind, key }) => [kind, key])).toEqual([
      ['estimate', 'm:call'],
      ['client', 'call'],
    ])
  })

  it('normaliza las partidas antes de guardarlas como borrador', () => {
    const suggestion = {
      message: 'Propuesta',
      lines: [
        {
          description: 'Instalación eléctrica: cableado y comprobación de los mecanismos',
          details: null,
          kind: 'labor',
          unit: 'servicio',
          quantity: 1,
          unitPriceCents: 50000,
        },
      ],
    }
    const result = autoSaveCandidates(
      message(tool('tool-proponer_presupuesto', { ...estimate, suggestion })),
      new Set(),
    )
    expect(result).toMatchObject([
      {
        kind: 'estimate',
        proposal: {
          ...estimate,
          suggestion: {
            ...suggestion,
            lines: [
              {
                ...suggestion.lines[0],
                description: 'Instalación eléctrica',
                details: 'cableado y comprobación de los mecanismos',
              },
            ],
          },
        },
      },
    ])
  })

  it('acepta propuestas con la entrada ya disponible aunque falte el resultado', () => {
    const result = autoSaveCandidates(
      message(tool('tool-proponer_cliente', client, 'input-available')),
      new Set(),
    )
    expect(result).toHaveLength(1)
  })

  it.each([
    ['en streaming', tool('tool-proponer_cliente', client, 'input-streaming')],
    ['con datos no válidos', tool('tool-proponer_cliente', { name: '' })],
    ['de otra herramienta', tool('tool-buscar', {})],
    [
      'ya guardada',
      tool('tool-proponer_cliente', client, 'output-available', {
        estado: 'cliente_guardado',
        clientId,
      }),
    ],
  ])('ignora una propuesta %s', (_name, part) => {
    expect(autoSaveCandidates(message(part), new Set())).toEqual([])
  })

  it('no repite lo ya intentado ni mira mensajes del usuario', () => {
    const parts = [tool('tool-proponer_presupuesto', estimate)]
    expect(autoSaveCandidates(message(...parts), new Set(['m:call']))).toEqual([])
    const user = { id: 'u', role: 'user', parts: [] } as unknown as UIMessage
    expect(autoSaveCandidates(user, new Set())).toEqual([])
  })
})
