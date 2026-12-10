import { describe, expect, it } from 'vitest'

import { validateInvoiceSearch } from './invoice-navigation'

describe('invoice navigation', () => {
  it('retains the selected section on refresh', () => {
    expect(validateInvoiceSearch({ seccion: 'resumen' })).toEqual({ seccion: 'resumen' })
    expect(validateInvoiceSearch({ seccion: 'documento' })).toEqual({ seccion: 'documento' })
    expect(validateInvoiceSearch({ seccion: 'cobros' })).toEqual({ seccion: 'cobros' })
  })

  it('drops unknown sections instead of inventing one', () => {
    expect(validateInvoiceSearch({ seccion: 'unknown' })).toEqual({})
    expect(validateInvoiceSearch({ seccion: 'resumen', other: 'x' })).toEqual({
      seccion: 'resumen',
    })
    expect(validateInvoiceSearch({})).toEqual({})
  })
})
