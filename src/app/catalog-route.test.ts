import { describe, expect, it, vi } from 'vitest'

import { Route } from '@/routes/catalogo'

vi.mock('@/features/auth', () => ({ requirePermission: () => () => undefined }))
vi.mock('@/features/catalog', () => ({ CatalogPage: () => null }))

describe('enlaces del catálogo', () => {
  it('acepta solo el acceso directo al formulario de material', () => {
    const validate = Route.options.validateSearch
    if (typeof validate !== 'function') throw new Error('Missing catalog search validator')
    expect(validate({ nuevo: 'material', q: 'tornillo' })).toEqual({
      q: 'tornillo',
      nuevo: 'material',
    })
    expect(validate({ nuevo: 'otro' })).toEqual({})
  })
})
