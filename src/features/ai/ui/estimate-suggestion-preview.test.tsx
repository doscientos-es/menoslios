import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    params,
  }: {
    children: React.ReactNode
    to: string
    params: Record<string, string>
  }) => <a href={to.replace('$estimateId', params.estimateId ?? '')}>{children}</a>,
}))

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

  it('labels the partial subtotal and allows explicit application of complete items only', () => {
    const apply = vi.fn()
    const html = renderToStaticMarkup(
      <EstimateSuggestionPreview
        suggestion={{
          message: 'Revisa esta propuesta.',
          lines: [complete, { ...complete, description: 'Instalación', unitPriceCents: null }],
        }}
        onApply={apply}
      />,
    )
    expect(html).not.toContain('Revisa esta propuesta.')
    expect(html).toContain('Pendiente: precio.')
    expect(html).toContain('Subtotal parcial')
    expect(html).toContain('Solo incluye 1 de 2 partidas con cantidad y precio.')
    expect(html).toContain('1 partida por completar.')
    expect(html).toContain('Solo se añadirán las completas.')
    expect(html).toContain('Añadir al borrador')
    expect(html.match(/<button/g)).toHaveLength(1)
    expect(apply).not.toHaveBeenCalled()
  })

  it('keeps unknown quantities visible and never offers to apply incomplete-only suggestions', () => {
    const html = renderToStaticMarkup(
      <EstimateSuggestionPreview
        suggestion={{ message: '¿Cuántos metros?', lines: [{ ...complete, quantity: null }] }}
        onApply={vi.fn()}
      />,
    )
    expect(html).toContain('¿Cuántos metros?')
    expect(html).toContain('Pendiente: cantidad.')
    expect(html).not.toContain('Subtotal')
    expect(html).not.toContain('<button')
  })

  it('shows grounded client, line amount, subtotal and a single review action without claiming persistence', () => {
    const review = vi.fn()
    const html = renderToStaticMarkup(
      <EstimateSuggestionPreview
        suggestion={{
          message: 'Sujeto a confirmar el acceso al cuarto de calderas.',
          lines: [
            { ...complete, description: 'Revisión de caldera', unit: 'hora', unitPriceCents: 5500 },
            { ...complete, description: 'Desplazamiento incluido', unitPriceCents: 0 },
          ],
        }}
        review={{ title: 'Revisión de caldera', client: 'Empresa Ejemplo', onOpen: review }}
      />,
    )
    expect(html).toMatch(/2 h × 55,00\s€ \/ h.*?110,00\s€/s)
    expect(html).toContain('Empresa Ejemplo')
    expect(html).toContain('Sujeto a confirmar')
    expect(html).toContain('Subtotal de las partidas')
    expect(html).toMatch(/<dd[^>]*>110,00\s€/s)
    expect(html).toMatch(/0,00\s€/s)
    expect(html).toContain('sin IVA')
    expect(html).toContain('No se guardará ni se enviará todavía.')
    expect(html).toContain('Revisar borrador')
    expect(html.match(/<button/g)).toHaveLength(1)
    expect(review).not.toHaveBeenCalled()
  })

  it('calls out an unbound customer rather than guessing one', () => {
    const html = renderToStaticMarkup(
      <EstimateSuggestionPreview
        suggestion={{ message: 'Propuesta', lines: [] }}
        review={{ onOpen: vi.fn() }}
      />,
    )
    expect(html).toContain('Cliente por elegir')
    expect(html).toContain('Sin partidas todavía')
    expect(html).toContain('Revisar borrador')
    expect(html).not.toContain('Subtotal')
  })

  it('does not offer to apply unsafe monetary values or show a fabricated subtotal', () => {
    const html = renderToStaticMarkup(
      <EstimateSuggestionPreview
        suggestion={{
          message: 'Propuesta',
          lines: [{ ...complete, quantity: 999_999_999, unitPriceCents: 99_999_999_999 }],
        }}
        onApply={vi.fn()}
      />,
    )
    expect(html).toContain('No se puede calcular el subtotal')
    expect(html).not.toContain('Añadir al borrador')
    expect(html).not.toContain('<dd')
  })

  describe('draft saved by the assistant', () => {
    const suggestion = { message: 'Propuesta', lines: [complete] }

    it('offers open, review-send and undo, and says it was not sent', () => {
      const html = renderToStaticMarkup(
        <EstimateSuggestionPreview
          suggestion={suggestion}
          review={{ savedId: 'draft-1', onUndo: vi.fn(), onReviewSend: vi.fn() }}
        />,
      )
      expect(html).toContain('Guardado como borrador. No se ha enviado.')
      expect(html).toContain('href="/presupuestos/draft-1"')
      expect(html).toContain('Revisar envío')
      expect(html).toContain('Deshacer')
      expect(html).not.toContain('Revisar borrador')
    })

    it('hides send review when the client has no email and undo when it is not allowed', () => {
      const html = renderToStaticMarkup(
        <EstimateSuggestionPreview suggestion={suggestion} review={{ savedId: 'draft-1' }} />,
      )
      expect(html).toContain('Abrir')
      expect(html).not.toContain('Revisar envío')
      expect(html).not.toContain('Deshacer')
    })

    it('replaces every action with a plain note once it is undone', () => {
      const html = renderToStaticMarkup(
        <EstimateSuggestionPreview
          suggestion={suggestion}
          review={{ undone: true, onUndo: vi.fn(), onReviewSend: vi.fn() }}
        />,
      )
      expect(html).toContain('Borrador deshecho.')
      expect(html).not.toContain('<button')
      expect(html).not.toContain('<a ')
    })
  })

  it('shows a return path to the editor without claiming a draft has been persisted', () => {
    const html = renderToStaticMarkup(
      <EstimateSuggestionPreview
        suggestion={{ message: 'Revisión', lines: [complete] }}
        applied={{ isNew: true, onReview: vi.fn() }}
      />,
    )
    expect(html).toContain('Aún no has guardado el borrador.')
    expect(html).toContain('Volver al presupuesto')
    expect(html).not.toContain('Borrador guardado')
  })
})
