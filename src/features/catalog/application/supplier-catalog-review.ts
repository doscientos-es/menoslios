import type { SupplierCatalogSuggestion } from '@/features/ai'
import { formLimits } from '@/shared/domain/form-limits'
import { parseEuros } from '@/shared/domain/money'
import type { CatalogItem } from '@/shared/domain/types'

import { catalogReferenceKey } from '../domain/catalog-reference'
import type { CatalogInput } from './catalog-import'

export type SupplierReviewRow = SupplierCatalogSuggestion['lines'][number] & {
  id: number
  sourceUnit: string | null
  selected: boolean
  salePrice: string
}

export function newSupplierReview(lines: SupplierCatalogSuggestion['lines']): SupplierReviewRow[] {
  return lines.map((line, id) => ({
    ...line,
    id,
    sourceUnit: line.unit,
    netUnitCostCents: line.unit ? line.netUnitCostCents : null,
    selected: false,
    salePrice: '',
  }))
}

const euroInput = /^(?:\d+(?:[.,]\d{1,2})?|\d{1,3}(?:\.\d{3})+,\d{1,2})$/

export function prepareSupplierReview(rows: SupplierReviewRow[], catalog: readonly CatalogItem[]) {
  const taken = new Set(catalog.map(({ sku }) => catalogReferenceKey(sku)))
  const names = new Set(catalog.map(({ name }) => name.trim().toLocaleLowerCase('es-ES')))
  const duplicates = new Set<number>()
  const errors = new Map<number, string>()
  const items: CatalogInput[] = []
  for (const row of rows) {
    const reference = row.reference?.trim() ?? ''
    const key = catalogReferenceKey(reference)
    const name = row.name.trim()
    const nameKey = name.toLocaleLowerCase('es-ES')
    if (key ? taken.has(key) : names.has(nameKey)) {
      duplicates.add(row.id)
      if (row.selected) errors.set(row.id, 'Esta referencia o artículo ya está incluido.')
      continue
    }
    if (!row.selected) continue
    const unit = row.unit?.trim() ?? ''
    const rawPrice = row.salePrice.trim()
    const unitPriceCents = parseEuros(rawPrice)
    if (!unit || unit.length > formLimits.unit) {
      errors.set(row.id, 'Indica la unidad (por ejemplo, ud o m²).')
    } else if (!euroInput.test(rawPrice) || unitPriceCents > formLimits.monetaryAmount * 100) {
      errors.set(row.id, 'Introduce el precio de venta en euros, sin IVA.')
    } else {
      items.push({ name, sku: reference, unit, kind: 'material', category: '', unitPriceCents })
      if (key) taken.add(key)
      names.add(nameKey)
    }
  }
  return { items, duplicates, errors }
}
