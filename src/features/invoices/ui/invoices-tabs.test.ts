import { describe, expect, it } from 'vitest'

import { validateInvoicesSearch } from './invoices-tabs'

describe('facturas tabs', () => {
  it.each(['emitidas', 'borradores', 'visitas'])('supports direct links to %s', (tab) => {
    expect(validateInvoicesSearch({ tab })).toEqual({ tab })
  })

  it('preserves the search query while rejecting unknown tabs', () => {
    expect(validateInvoicesSearch({ q: 'cliente', tab: 'desconocido' })).toEqual({ q: 'cliente' })
  })

  it('conserva los límites de emisión válidos junto a los filtros de cobro', () => {
    expect(
      validateInvoicesSearch({ desde: '2026-01-01', hasta: '2026-12-31', cobro: 'vencidas' }),
    ).toEqual({
      desde: '2026-01-01',
      hasta: '2026-12-31',
      cobro: 'vencidas',
    })
    expect(validateInvoicesSearch({ desde: 42, hasta: '2026-02-30' })).toEqual({})
  })

  it('limits the search query length', () => {
    expect(validateInvoicesSearch({ q: 'x'.repeat(500) }).q).toHaveLength(120)
  })
})
