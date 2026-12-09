import { describe, expect, it } from 'vitest'

import { validateWorkOrderSearch } from './work-order-navigation'

describe('work order navigation', () => {
  it('retains the selected section on refresh', () => {
    expect(validateWorkOrderSearch({ seccion: 'planificacion' })).toEqual({
      seccion: 'planificacion',
    })
    expect(validateWorkOrderSearch({ seccion: 'estructura' })).toEqual({ seccion: 'estructura' })
    expect(validateWorkOrderSearch({ seccion: 'costes' })).toEqual({ seccion: 'costes' })
    expect(validateWorkOrderSearch({ seccion: 'historial' })).toEqual({ seccion: 'historial' })
  })

  it('drops unknown sections instead of inventing one', () => {
    expect(validateWorkOrderSearch({ seccion: 'unknown' })).toEqual({})
    expect(validateWorkOrderSearch({ seccion: 'resumen', other: 'x' })).toEqual({
      seccion: 'resumen',
    })
    expect(validateWorkOrderSearch({})).toEqual({})
  })
})
