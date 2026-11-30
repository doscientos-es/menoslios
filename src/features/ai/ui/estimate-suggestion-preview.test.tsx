import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { EstimateSuggestionPreview } from './estimate-suggestion-preview'

describe('estimate suggestion review', () => {
  const complete = {
    description: 'Cable',
    details: null,
    kind: 'material' as const,
    unit: 'm',
    quantity: 2,
    unitPriceCents: 350,
  }

  it('distinguishes complete items from missing prices before the user applies them', () => {
    const html = renderToStaticMarkup(
      <EstimateSuggestionPreview
        suggestion={{
          message: 'Revisa esta propuesta.',
          lines: [complete, { ...complete, description: 'Instalación', unitPriceCents: null }],
        }}
        onApply={vi.fn()}
      />,
    )
    expect(html).toContain('Revisa esta propuesta.')
    expect(html).toContain('Precio pendiente')
    expect(html).toContain('Una partida necesita más datos')
    expect(html).toContain('Añadir al presupuesto')
    expect(html).toContain('no sustituyen las que ya tienes')
  })

  it('never offers to apply incomplete suggestions', () => {
    const html = renderToStaticMarkup(
      <EstimateSuggestionPreview
        suggestion={{ message: '¿Cuántos metros?', lines: [{ ...complete, quantity: null }] }}
        onApply={vi.fn()}
      />,
    )
    expect(html).toContain('Cantidad pendiente')
    expect(html).not.toContain('Añadir al presupuesto')
  })

  it('shows the line amount, an explicit create action and a reminder that the draft stays unsent', () => {
    const html = renderToStaticMarkup(
      <EstimateSuggestionPreview
        suggestion={{
          message: 'Dos horas de revisión.',
          lines: [
            { ...complete, description: 'Revisión de caldera', unit: 'hora', unitPriceCents: 5500 },
          ],
        }}
        review={{ actionLabel: 'Crear presupuesto', onOpen: vi.fn() }}
      />,
    )
    expect(html).toMatch(/2 h × 55,00\s€ \/ h.*?110,00\s€/s)
    expect(html).toContain('Importes sin IVA')
    expect(html).toContain('Elige el cliente')
    expect(html).toContain('No se enviará al cliente')
    expect(html).toContain('Crear presupuesto')
    expect(html).not.toMatch(/<button[^>]*\s(?:disabled|aria-disabled)(?:=|(?=\s|>))/)
  })

  it('shows a return path to the editor without claiming a draft has been persisted', () => {
    const html = renderToStaticMarkup(
      <EstimateSuggestionPreview
        suggestion={{ message: 'Revisión', lines: [complete] }}
        applied={{ isNew: true, onReview: vi.fn() }}
      />,
    )
    expect(html).toContain('Revisa y guarda el borrador.')
    expect(html).toContain('Revisar presupuesto')
    expect(html).not.toContain('Borrador guardado')
  })
})
