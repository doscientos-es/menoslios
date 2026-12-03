import { describe, expect, it } from 'vitest'

import type { CatalogItem } from '@/shared/domain/types'

import type { CatalogAttribute } from '../domain/catalog-attributes'
import { defaultCatalogMapping, planCatalogMapping } from './catalog-mapped-import'

const attributes: CatalogAttribute[] = [
  { id: 'finish', label: 'Acabado', type: 'text' },
  { id: 'format', label: 'Formatos cm', type: 'text' },
  { id: 'colors', label: 'Colores variantes', type: 'list' },
  { id: 'thickness', label: 'Espesores mm', type: 'number' },
  { id: 'rectified', label: 'Rectificado', type: 'boolean' },
  { id: 'file', label: 'Archivo catálogo', type: 'text' },
  { id: 'link', label: 'URL catálogo', type: 'url' },
  { id: 'product', label: 'Tipo producto', type: 'text' },
]
const headers = [
  'coleccion',
  'familia',
  'tipo_producto',
  'acabado',
  'formatos_cm',
  'colores_variantes',
  'espesores_mm',
  'rectificado',
  'archivo_catalogo',
  'url_catalogo',
]
const mapping = defaultCatalogMapping(headers, attributes)

describe('catalog mapping', () => {
  it('maps a fictitious tile workbook without inventing separate products or costs', () => {
    const result = planCatalogMapping(
      [
        [],
        headers,
        [
          'Cerámica Demo',
          'Piedra',
          'Porcelánico',
          'Mate',
          '60x120 cm',
          'Marfil; Taupe; Pearl',
          '20 mm',
          'Sí',
          'Ficha.pdf',
          'https://example.test/ficha.pdf',
        ],
        [
          'Piscina Demo',
          'Piscina',
          'Porcelánico',
          '',
          '15x15 cm',
          'Gris; Blanco',
          '',
          'No',
          '',
          '',
        ],
      ],
      mapping,
      attributes,
      [],
      false,
    )
    expect(result).toEqual({
      rows: [
        {
          kind: 'create',
          line: 3,
          values: {
            name: 'Cerámica Demo',
            category: 'Piedra',
            sku: '',
            kind: 'material',
            unit: 'ud',
            unitPriceCents: null,
            customAttributes: {
              finish: 'Mate',
              format: '60x120 cm',
              colors: ['Marfil', 'Taupe', 'Pearl'],
              thickness: 20,
              rectified: true,
              file: 'Ficha.pdf',
              link: 'https://example.test/ficha.pdf',
              product: 'Porcelánico',
            },
          },
        },
        {
          kind: 'create',
          line: 4,
          values: {
            name: 'Piscina Demo',
            category: 'Piscina',
            sku: '',
            kind: 'material',
            unit: 'ud',
            unitPriceCents: null,
            customAttributes: {
              format: '15x15 cm',
              colors: ['Gris', 'Blanco'],
              rectified: false,
              product: 'Porcelánico',
            },
          },
        },
      ],
    })
  })

  it('updates only one explicit reference after opting in and preserves blank/unmapped values', () => {
    const existing: CatalogItem = {
      id: 'old',
      tenantId: 'company',
      sku: 'A1',
      name: 'Antes',
      kind: 'other',
      category: 'Familia',
      unit: 'm²',
      unitPriceCents: 500,
      catalogRevision: '2026-12-01',
      customAttributes: { thickness: 20 },
    }
    const rows = [
      ['Código proveedor', 'Serie', 'Acabado', 'PVP'],
      [' a1 ', 'Nueva', 'Pulido', ''],
    ]
    const targets = ['Referencia', 'Nombre', 'finish', 'Precio']
    expect(planCatalogMapping(rows, targets, attributes, [existing], false)).toMatchObject({
      rows: [{ kind: 'skip' }],
    })
    expect(planCatalogMapping(rows, targets, attributes, [existing], true)).toEqual({
      rows: [
        {
          kind: 'update',
          line: 2,
          previous: existing,
          values: {
            sku: 'A1',
            name: 'Nueva',
            kind: 'other',
            category: 'Familia',
            unit: 'm²',
            unitPriceCents: 500,
            customAttributes: { finish: 'Pulido' },
          },
        },
      ],
    })
  })

  it('does not silently merge same-name formats that lack a stable reference', () => {
    const rows = [
      ['Nombre', 'Formatos cm', 'SKU'],
      ['Colección demo', '30x30', ''],
      ['Colección demo', '60x60', ''],
      ['Colección demo', '60x60', 'B1'],
      ['Colección demo', '90x90', 'B2'],
    ]
    expect(
      planCatalogMapping(rows, ['Nombre', 'format', 'Referencia'], attributes, [], true),
    ).toMatchObject({
      rows: [
        { kind: 'create' },
        { kind: 'skip', reason: expect.stringContaining('referencia') },
        { kind: 'create' },
        { kind: 'create' },
      ],
    })
  })

  it('skips bad typed values and refuses destination collisions', () => {
    const rows = [
      ['Nombre', 'Página'],
      ['Demo', 'javascript:example()'],
    ]
    expect(planCatalogMapping(rows, ['Nombre', 'link'], attributes, [], false)).toMatchObject({
      rows: [{ kind: 'skip', reason: expect.stringContaining('enlace') }],
    })
    expect(planCatalogMapping(rows, ['Nombre', 'Nombre'], attributes, [], false)).toHaveProperty(
      'error',
    )
  })
})
