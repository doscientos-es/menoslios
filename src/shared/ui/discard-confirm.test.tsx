import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { DiscardConfirm } from './discard-confirm'

vi.mock('@doscientos/ui', () => ({
  Button: ({ children }: { children: ReactNode }) => <button type="button">{children}</button>,
}))

describe('DiscardConfirm', () => {
  it('names the question and both answers', () => {
    const html = renderToStaticMarkup(
      <DiscardConfirm onKeepEditing={vi.fn()} onDiscard={vi.fn()} />,
    )
    expect(html).toContain('role="alert"')
    expect(html).toContain('¿Descartar los cambios?')
    expect(html).toContain('Los cambios de este formulario todavía no se han guardado.')
    expect(html).toContain('Seguir editando')
    expect(html).toContain('Descartar cambios')
  })

  it('accepts a custom question and discard label', () => {
    const html = renderToStaticMarkup(
      <DiscardConfirm
        title="¿Descartar esta actividad pendiente?"
        description="No se enviará a la empresa."
        discardLabel="Descartar actividad"
        onKeepEditing={vi.fn()}
        onDiscard={vi.fn()}
      />,
    )
    expect(html).toContain('¿Descartar esta actividad pendiente?')
    expect(html).toContain('No se enviará a la empresa.')
    expect(html).toContain('Descartar actividad')
  })
})
