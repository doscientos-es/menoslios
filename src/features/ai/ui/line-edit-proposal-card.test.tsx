import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import type { EstimateLine } from '@/shared/domain/types'

import { LineEditProposalCard } from './line-edit-proposal-card'

const proposal = {
  estimateId: '53dc7a50-4448-487b-ad1b-2d27cfdb8a22',
  lineId: 'b09c0aa0-04b2-4a7a-bb51-ebc48792f843',
  description: null,
  quantity: 3,
  unit: null,
  unitPriceCents: 2000,
}
const line = {
  id: proposal.lineId,
  description: 'Pintar',
  quantity: 2,
  unit: 'h',
  unitPriceCents: 1000,
} as EstimateLine

const render = (props: Partial<Parameters<typeof LineEditProposalCard>[0]> = {}) =>
  renderToStaticMarkup(
    <LineEditProposalCard
      proposal={proposal}
      line={line}
      canApply
      applied={false}
      onApply={vi.fn()}
      {...props}
    />,
  )

describe('tarjeta de edición de partida', () => {
  it('compara la partida actual con la propuesta y conserva lo que no cambia', () => {
    const html = render()
    expect(html).toMatch(/Actual:.*Pintar · 2 h · 10,00\s€ \/ unidad/)
    expect(html).toMatch(/Propuesta:.*Pintar · 3 h · 20,00\s€ \/ unidad/)
    expect(html).toContain('Aplicar al borrador')
    expect(html).not.toContain('Partida actualizada')
  })

  it('sin el borrador abierto solo pide abrirlo y no deja aplicar', () => {
    const html = render({ line: undefined, canApply: false })
    expect(html).toContain('Abre el presupuesto en borrador')
    expect(html).not.toContain('Actual:')
    expect(html).toMatch(/<button[^>]*disabled/)
  })

  it('no permite aplicar sin permiso', () => {
    expect(render({ canApply: false })).toMatch(/<button[^>]*disabled/)
  })

  it('tras aplicar avisa y bloquea un segundo clic', () => {
    const html = render({ applied: true })
    expect(html).toContain('Partida actualizada en el borrador')
    expect(html).toMatch(/<button[^>]*disabled/)
  })
})
