import { describe, expect, it } from 'vitest'

import {
  estimateSectionForField,
  resolveEstimateSection,
  validateEstimateSearch,
} from './estimate-navigation'

describe('estimate navigation', () => {
  it('retains the selected section on refresh', () => {
    expect(validateEstimateSearch({ seccion: 'datos' })).toEqual({ seccion: 'datos' })
    expect(validateEstimateSearch({ seccion: 'partidas' })).toEqual({ seccion: 'partidas' })
    expect(validateEstimateSearch({ seccion: 'cobro' })).toEqual({ seccion: 'cobro' })
    expect(validateEstimateSearch({ seccion: 'condiciones' })).toEqual({
      seccion: 'condiciones',
    })
    expect(validateEstimateSearch({ seccion: 'documento' })).toEqual({ seccion: 'documento' })
    expect(validateEstimateSearch({ seccion: 'gestion' })).toEqual({ seccion: 'gestion' })
  })

  it('drops unknown sections instead of inventing one', () => {
    expect(validateEstimateSearch({ seccion: 'unknown' })).toEqual({})
    expect(validateEstimateSearch({ seccion: 'datos', other: 'x' })).toEqual({ seccion: 'datos' })
    expect(validateEstimateSearch({})).toEqual({})
  })

  it('maps each validation problem to the tab that shows its field', () => {
    expect(estimateSectionForField('client')).toBe('datos')
    expect(estimateSectionForField('title')).toBe('datos')
    expect(estimateSectionForField('validUntil')).toBe('datos')
    expect(estimateSectionForField('price')).toBe('partidas')
    expect(estimateSectionForField('lines')).toBe('partidas')
    expect(estimateSectionForField('sections')).toBe('partidas')
  })

  it('clamps the requested tab to the tabs the current mode has', () => {
    expect(resolveEstimateSection('gestion', 'draft')).toBe('datos')
    expect(resolveEstimateSection('documento', 'draft')).toBe('datos')
    expect(resolveEstimateSection('datos', 'published')).toBe('documento')
    expect(resolveEstimateSection('condiciones', 'published')).toBe('documento')
    expect(resolveEstimateSection(undefined, 'draft')).toBe('datos')
    expect(resolveEstimateSection(undefined, 'published')).toBe('documento')
  })

  it('clamps condiciones to datos when the format has no conditions tab', () => {
    expect(resolveEstimateSection('condiciones', 'draft', false)).toBe('datos')
    expect(resolveEstimateSection('condiciones', 'draft', true)).toBe('condiciones')
  })
})
