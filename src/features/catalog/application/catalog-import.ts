import { formLimits } from '@/shared/domain/form-limits'
import { parseOptionalUnitPrice } from '@/shared/domain/money'
import { normalizeHeader, type ImportSchema } from '@/shared/domain/table-import'
import type { CatalogItem, CatalogKind } from '@/shared/domain/types'

import { allocateCatalogReference, catalogReferenceKey } from '../domain/catalog-reference'

export type CatalogInput = Omit<CatalogItem, 'id' | 'tenantId' | 'catalogRevision'>

const kinds: Record<string, CatalogKind> = {
  material: 'material',
  materiales: 'material',
  manodeobra: 'labor',
  labor: 'labor',
  servicio: 'labor',
  servicios: 'labor',
  otros: 'other',
  otro: 'other',
  other: 'other',
}

export const catalogImportSchema: ImportSchema<CatalogInput> = {
  singular: 'artículo',
  plural: 'artículos de catálogo',
  columns: [
    {
      label: 'Nombre',
      aliases: ['Artículo', 'Descripción'],
      required: true,
      hint: 'Nombre del artículo.',
      example: 'Alicatado de pared',
    },
    {
      label: 'Referencia',
      aliases: ['SKU', 'Código', 'Codigo'],
      hint: 'Código interno único. Si está vacío, se asigna uno al importar.',
      example: 'MAT-001',
    },
    {
      label: 'Tipo',
      hint: 'Solo: Material, Mano de obra u Otros. Si se deja vacío será Material.',
      example: 'Mano de obra',
    },
    {
      label: 'Categoría',
      aliases: ['Categoria', 'Familia'],
      hint: 'Agrupa artículos.',
      example: 'Reformas',
    },
    {
      label: 'Unidad',
      aliases: ['Ud'],
      hint: 'ud, m², h, etc. Si se deja vacío será ud.',
      example: 'm²',
    },
    {
      label: 'Precio',
      aliases: ['Precio unitario', 'PVP'],
      hint: 'Precio de venta sin IVA. Déjalo vacío si lo decides al presupuestar.',
      example: '24,50',
    },
  ],
  parse(row) {
    const name = row['Nombre'] ?? ''
    if (!name.trim()) return { ok: false, error: 'Falta el nombre.' }
    if (name.length > formLimits.catalogName)
      return { ok: false, error: `El nombre supera ${formLimits.catalogName} caracteres.` }
    const sku = (row['Referencia'] ?? '').trim()
    if (sku.length > formLimits.sku)
      return { ok: false, error: `La referencia supera ${formLimits.sku} caracteres.` }
    const category = row['Categoría'] ?? ''
    if (category.length > formLimits.category)
      return { ok: false, error: `La categoría supera ${formLimits.category} caracteres.` }
    const unit = row['Unidad'] || 'ud'
    if (unit.length > formLimits.unit)
      return { ok: false, error: `La unidad supera ${formLimits.unit} caracteres.` }
    const rawKind = row['Tipo'] ?? ''
    const kind = rawKind ? kinds[normalizeHeader(rawKind)] : 'material'
    if (!kind) return { ok: false, error: `Tipo no válido: ${rawKind}` }
    const rawPrice = (row['Precio'] ?? '').replace(/€/g, '')
    const price = parseOptionalUnitPrice(rawPrice, Math.round(formLimits.monetaryAmount * 100))
    if (!price.ok) return { ok: false, error: `Precio no válido: ${row['Precio'] ?? ''}` }
    return {
      ok: true,
      value: {
        name: name.trim(),
        sku,
        kind,
        category,
        unit,
        unitPriceCents: price.cents,
      },
    }
  },
  duplicateKeys: (item) => [
    catalogReferenceKey(item.sku)
      ? `sku:${catalogReferenceKey(item.sku)}`
      : `name:${item.name.toLowerCase()}`,
  ],
}

/** Keys of the catalog already stored, in the same form as `duplicateKeys`. */
export function catalogKeys(items: CatalogItem[]): Set<string> {
  return new Set(
    items.flatMap((item) => [
      ...catalogImportSchema.duplicateKeys(item),
      // A subsequent reference-less import must still recognize rows previously assigned a code.
      `name:${item.name.trim().toLowerCase()}`,
    ]),
  )
}

export function prepareCatalogImports(
  items: CatalogInput[],
  catalog: readonly CatalogItem[],
  tenantId: string,
  newId: () => string,
): CatalogItem[] {
  const used = new Set([...catalog, ...items].map(({ sku }) => catalogReferenceKey(sku)))
  return items.map((item) => ({
    ...item,
    id: newId(),
    tenantId,
    sku: item.sku.trim() || allocateCatalogReference(used),
  }))
}
