import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { EmptyPanel, PageLoading } from './page-states'

describe('page feedback', () => {
  it.each([
    ['content', 'Cargando pantalla…'],
    ['workspace', 'Preparando tu espacio…'],
  ] as const)('announces the %s skeleton without a second visible loader', (layout, message) => {
    const html = renderToStaticMarkup(<PageLoading layout={layout} />)
    expect(html).toContain(`<output class="sr-only">${message}</output>`)
    expect(html).not.toContain('data-slot="spinner"')
    expect(html).toMatch(/aria-hidden="true" data-slot="skeleton"/)
    expect(html).toContain('grid-cols-2')
  })

  it('shows a helpful action without exposing the decorative icon', () => {
    const html = renderToStaticMarkup(
      <EmptyPanel icon={<span>icono</span>} title="Sin datos" description="Añade el primero.">
        <button>Crear</button>
      </EmptyPanel>,
    )
    expect(html).toContain('Sin datos')
    expect(html).toContain('Añade el primero.')
    expect(html).toContain('<button>Crear</button>')
    expect(html).toContain('aria-hidden="true"')
  })
})
