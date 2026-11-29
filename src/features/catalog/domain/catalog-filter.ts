import { fuzzySearch } from '@/shared/domain/fuzzy-search'
import type { CatalogItem, CatalogKind } from '@/shared/domain/types'

export type CatalogFilters = {
  query: string
  kind: 'all' | CatalogKind
  category: string
  zeroPriceOnly: boolean
}

export function findCatalogItems(items: readonly CatalogItem[], filters: CatalogFilters) {
  const matching = items.filter(
    (item) =>
      (filters.kind === 'all' || item.kind === filters.kind) &&
      (filters.category === 'all' || item.category === filters.category) &&
      fuzzySearch(filters.query, item.sku, item.name, item.category, item.kind, item.unit),
  )
  const zeroPrice = matching.filter((item) => item.unitPriceCents === 0)
  return { items: filters.zeroPriceOnly ? zeroPrice : matching, zeroPriceCount: zeroPrice.length }
}
