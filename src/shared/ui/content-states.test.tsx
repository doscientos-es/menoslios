import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { ContentError, ContentLoading } from './content-states'

describe('content states', () => {
  it.each(['rows', 'detail', 'panel'] as const)('announces %s loading only once', (layout) => {
    const markup = renderToStaticMarkup(
      <ContentLoading label="Cargando registros…" layout={layout} />,
    )

    expect(markup).toContain('<output class="sr-only">Cargando registros…</output>')
    expect(markup.match(/Cargando registros…/g)).toHaveLength(1)
    expect(markup).toContain('aria-hidden="true"')
  })

  it('announces a plain-language read error with a retry button', () => {
    const markup = renderToStaticMarkup(
      <ContentError title="No se pudieron cargar las facturas" onRetry={vi.fn()} />,
    )

    expect(markup).toContain('role="alert"')
    expect(markup).toContain('No se pudieron cargar las facturas')
    expect(markup).toMatch(/<button[^>]*>Reintentar<\/button>/)
  })
})
