import { describe, expect, it } from 'vitest'

import { validateClientSearch } from './client-navigation'

describe('client navigation', () => {
  it('retains the selected section on refresh', () => {
    expect(validateClientSearch({ seccion: 'centros' })).toEqual({ seccion: 'centros' })
    expect(validateClientSearch({ seccion: 'visitas' })).toEqual({ seccion: 'visitas' })
    expect(validateClientSearch({ seccion: 'relevo' })).toEqual({ seccion: 'relevo' })
    expect(validateClientSearch({ seccion: 'solicitudes' })).toEqual({ seccion: 'solicitudes' })
  })

  it('drops unknown sections instead of inventing one', () => {
    expect(validateClientSearch({ seccion: 'unknown' })).toEqual({})
    expect(validateClientSearch({ seccion: 'ficha', other: 'x' })).toEqual({ seccion: 'ficha' })
    expect(validateClientSearch({})).toEqual({})
  })
})
