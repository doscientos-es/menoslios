import { describe, expect, it } from 'vitest'

import { validateContractSearch } from './contract-navigation'

describe('contract navigation', () => {
  it('retains the selected section on refresh', () => {
    expect(validateContractSearch({ seccion: 'trabajos' })).toEqual({ seccion: 'trabajos' })
    expect(validateContractSearch({ seccion: 'documento' })).toEqual({ seccion: 'documento' })
    expect(validateContractSearch({ seccion: 'finanzas' })).toEqual({ seccion: 'finanzas' })
    expect(validateContractSearch({ seccion: 'actividad' })).toEqual({ seccion: 'actividad' })
  })

  it('drops unknown sections instead of inventing one', () => {
    expect(validateContractSearch({ seccion: 'unknown' })).toEqual({})
    expect(validateContractSearch({ seccion: 'resumen', other: 'x' })).toEqual({
      seccion: 'resumen',
    })
    expect(validateContractSearch({})).toEqual({})
  })
})
