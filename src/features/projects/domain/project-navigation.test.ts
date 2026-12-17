import { describe, expect, it } from 'vitest'

import { validateProjectSearch } from './project-navigation'

describe('project navigation', () => {
  it('retains the selected section on refresh', () => {
    expect(validateProjectSearch({ seccion: 'planificacion' })).toEqual({
      seccion: 'planificacion',
    })
    expect(validateProjectSearch({ seccion: 'partes' })).toEqual({ seccion: 'partes' })
    expect(validateProjectSearch({ seccion: 'economia' })).toEqual({ seccion: 'economia' })
    expect(validateProjectSearch({ seccion: 'historial' })).toEqual({ seccion: 'historial' })
  })

  it('drops unknown sections instead of inventing one', () => {
    expect(validateProjectSearch({ seccion: 'unknown' })).toEqual({})
    expect(validateProjectSearch({ seccion: 'resumen', other: 'x' })).toEqual({
      seccion: 'resumen',
    })
    expect(validateProjectSearch({})).toEqual({})
  })
})

it('keeps list context across project sections', () => {
  const filters = { q: 'obra', tipo: 'work', estado: 'completed', responsable: 'abc', pagina: 2 }
  expect(validateProjectSearch({ ...filters, seccion: 'partes', extra: true })).toEqual({
    ...filters,
    seccion: 'partes',
  })
  expect(validateProjectSearch({ tipo: 'bad', estado: 'bad', pagina: -1 })).toEqual({})
})
