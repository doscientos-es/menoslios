import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { ProductUpdatesFeed, type ProductUpdate } from '@/features/product-updates'

const entry: ProductUpdate = {
  id: 'mejora-uno',
  date: '2026-10-14',
  category: 'improvement',
  title: 'Consulta más fácilmente',
  description: 'Una explicación para el usuario.',
}

const render = (entries: ProductUpdate[]) =>
  renderToStaticMarkup(<ProductUpdatesFeed entries={entries} scope="test" viewerId="user-1" />)

describe('ProductUpdatesFeed', () => {
  it('renders the editorial text and date', () => {
    const html = render([entry])
    expect(html).toContain('Historial de novedades')
    expect(html).toContain('14 de octubre de 2026')
    expect(html).toContain(entry.description)
  })
  it('has an empty state', () => {
    expect(render([])).toContain('Pronto compartiremos novedades.')
  })
  it('escapes text instead of rendering HTML', () => {
    expect(render([{ ...entry, description: '<script>alert(1)</script>' }])).toContain(
      '&lt;script&gt;',
    )
  })
  it('renders optional screenshots with alt text', () => {
    const html = render([
      { ...entry, image: { src: '/novedades/example.png', alt: 'Captura de ejemplo' } },
    ])
    expect(html).toContain('alt="Captura de ejemplo"')
  })
})
