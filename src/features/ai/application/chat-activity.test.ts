import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'

import { chatActivity } from './chat-activity'

const user = (parts: unknown[] = [{ type: 'text', text: 'hola' }]) =>
  ({ id: 'u', role: 'user', parts }) as UIMessage
const assistant = (parts: unknown[]) => ({ id: 'a', role: 'assistant', parts }) as UIMessage
const search = (state: string, input: unknown, output?: unknown, id = 'c1') => ({
  type: 'tool-buscar',
  toolCallId: id,
  state,
  input,
  output,
})

describe('actividad del asistente', () => {
  it('espera al modelo con «Pensando…» antes de recibir nada', () => {
    expect(chatActivity([user()])).toMatchObject({ label: 'Pensando…', inTool: false })
    expect(chatActivity([])).toMatchObject({ label: 'Pensando…', inTool: false })
  })

  it('describe una búsqueda con lo que se busca y dónde', () => {
    const state = chatActivity([
      user(),
      assistant([search('input-available', { type: 'catalogo', query: 'váter' })]),
    ])
    expect(state).toMatchObject({ label: 'Consultando «váter» en el catálogo…', inTool: true })
  })

  it('sin filtro nombra solo la entidad y recorta consultas largas', () => {
    expect(
      chatActivity([
        user(),
        assistant([search('input-available', { type: 'clientes', query: '' })]),
      ]).label,
    ).toBe('Consultando los clientes…')
    const long = chatActivity([
      user(),
      assistant([search('input-available', { type: 'inventario', query: 'x'.repeat(60) })]),
    ])
    expect(long.label).toBe(`Consultando «${'x'.repeat(39)}…» en el inventario…`)
  })

  it('cubre las herramientas de propuesta mientras se preparan', () => {
    const label = (type: string) =>
      chatActivity([user(), assistant([{ type, state: 'input-streaming', toolCallId: 't' }])])
    expect(label('tool-proponer_edicion_cliente').label).toBe('Preparando los cambios del cliente…')
    expect(label('tool-proponer_stock').label).toBe('Preparando el ajuste de stock…')
    expect(label('tool-proponer_edicion_partida').label).toBe('Preparando el cambio de la partida…')
    expect(label('tool-mostrar_trabajos_por_facturar')).toMatchObject({ inTool: true })
  })

  it('no trata como en curso una propuesta ya completa', () => {
    const state = chatActivity([
      user(),
      assistant([{ type: 'tool-proponer_cliente', state: 'input-available', toolCallId: 't' }]),
    ])
    expect(state).toMatchObject({ label: 'Pensando…', inTool: false })
  })

  it('deja constancia de las búsquedas terminadas del turno con su número de resultados', () => {
    const state = chatActivity([
      user(),
      assistant([
        search('output-available', { type: 'clientes', query: 'Ana' }, { matches: [{}, {}] }, 'a'),
        search('output-available', { type: 'presupuestos', query: '' }, { matches: [] }, 'b'),
        search('output-available', { type: 'inventario', query: 'k' }, { matches: [{}] }, 'c'),
        search(
          'output-available',
          { type: 'catalogo', query: 'k' },
          { matches: [], error: 'x' },
          'd',
        ),
        search('input-available', { type: 'clientes', query: 'Luis' }, undefined, 'e'),
      ]),
    ])
    expect(state.done.map((step) => step.label)).toEqual([
      'Consultó «Ana» en los clientes · 2 resultados',
      'Consultó los presupuestos · sin resultados',
      'Consultó «k» en el inventario · 1 resultado',
      'Consultó «k» en el catálogo · no se pudo consultar',
    ])
    expect(state.label).toBe('Consultando «Luis» en los clientes…')
  })

  it('ignora las búsquedas de turnos anteriores', () => {
    const old = assistant([
      search('output-available', { type: 'clientes', query: '' }, { matches: [] }),
    ])
    expect(chatActivity([user(), old, user()]).done).toEqual([])
  })

  it('indica audio y fotos mientras no llega texto, y deja de hacerlo al llegar', () => {
    const audio = user([{ type: 'file', mediaType: 'audio/wav', url: 'x' }])
    const photos = user([
      { type: 'file', mediaType: 'image/jpeg', url: 'x' },
      { type: 'file', mediaType: 'image/jpeg', url: 'y' },
    ])
    expect(chatActivity([audio]).label).toBe('Procesando el audio…')
    expect(chatActivity([photos]).label).toBe('Analizando 2 fotos…')
    const writing = assistant([{ type: 'text', state: 'streaming', text: 'Ya' }])
    expect(chatActivity([photos, writing])).toMatchObject({
      label: 'Pensando…',
      streamingText: true,
    })
  })
})
