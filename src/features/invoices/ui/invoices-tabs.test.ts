import { describe, expect, it } from 'vitest'

import { validateInvoicesSearch } from './invoices-tabs'

describe('facturas tabs', () => {
  it.each(['emitidas', 'trabajos', 'borradores', 'visitas'])(
    'supports direct links to %s',
    (tab) => {
      expect(validateInvoicesSearch({ tab })).toEqual({ tab })
    },
  )

  it('keeps the client and status filters in the URL so a detail view can return to them', () => {
    const cliente = '11111111-1111-4111-8111-111111111111'
    expect(validateInvoicesSearch({ cliente, estado: 'sent' })).toEqual({ cliente, estado: 'sent' })
    expect(validateInvoicesSearch({ cliente: 'no-uuid', estado: 'cancelada' })).toEqual({})
  })

  it('only accepts specific work and draft UUIDs with the matching tab and known source', () => {
    const id = '11111111-1111-4111-8111-111111111111'
    expect(validateInvoicesSearch({ tab: 'trabajos', trabajo: id })).toEqual({
      tab: 'trabajos',
      trabajo: id,
    })
    expect(
      validateInvoicesSearch({ tab: 'borradores', fuente: 'work_extra', borrador: id }),
    ).toEqual({
      tab: 'borradores',
      fuente: 'work_extra',
      borrador: id,
    })
    expect(
      validateInvoicesSearch({ tab: 'emitidas', fuente: 'work_extra', borrador: id, trabajo: id }),
    ).toEqual({ tab: 'emitidas' })
    expect(validateInvoicesSearch({ tab: 'borradores', fuente: 'invoices', borrador: id })).toEqual(
      { tab: 'borradores' },
    )
    expect(validateInvoicesSearch({ tab: 'trabajos', trabajo: '../../ruta' })).toEqual({
      tab: 'trabajos',
    })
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
