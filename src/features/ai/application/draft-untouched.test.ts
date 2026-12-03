import { describe, expect, it } from 'vitest'

import type { EstimateDraftProposal } from '../domain/chat-tools'
import { draftIsUntouched } from './draft-untouched'

const proposal: EstimateDraftProposal = {
  title: 'Reforma',
  clientId: 'client',
  suggestion: {
    message: 'Propuesta',
    lines: [
      {
        description: 'Pintar',
        details: null,
        kind: 'labor',
        unit: 'h',
        quantity: 2,
        unitPriceCents: 1000,
      },
    ],
  },
}
const saved = {
  clientId: 'client',
  title: 'Reforma',
  lines: [{ description: 'Pintar', quantity: 2, unitPriceCents: 1000 }],
} as never

describe('borrador de Lía sin tocar', () => {
  it('es true mientras coincide con la propuesta', () => {
    expect(draftIsUntouched(saved, proposal)).toBe(true)
  })

  it.each([
    ['otro cliente', { clientId: 'otro' }],
    ['otro título', { title: 'Otra reforma' }],
    ['partida añadida', { lines: [...(saved as { lines: unknown[] }).lines, {}] }],
    ['cantidad editada', { lines: [{ description: 'Pintar', quantity: 3, unitPriceCents: 1000 }] }],
    ['precio editado', { lines: [{ description: 'Pintar', quantity: 2, unitPriceCents: 1200 }] }],
    [
      'descripción editada',
      { lines: [{ description: 'Lijar', quantity: 2, unitPriceCents: 1000 }] },
    ],
  ])('es false si el usuario cambió algo: %s', (_name, change) => {
    expect(draftIsUntouched({ ...(saved as object), ...change } as never, proposal)).toBe(false)
  })

  it('no exige título ni cliente que la propuesta no fijó', () => {
    const open = { ...proposal, title: null, clientId: null }
    expect(draftIsUntouched({ ...(saved as object), title: 'Cualquiera' } as never, open)).toBe(
      true,
    )
  })
})
