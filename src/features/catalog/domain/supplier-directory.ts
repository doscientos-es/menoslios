import { fuzzySearch } from '@/shared/domain/fuzzy-search'

import { isSupplierEmail } from './supplier-order'

export type SupplierDirectoryRecord = {
  name: string
  email: string
  phone: string
}

export type SupplierDirectoryFilters = {
  query: string
  email: 'all' | 'valid' | 'needs-review'
  phone: 'all' | 'present' | 'missing'
  sort: 'name-asc' | 'name-desc'
}

/** Search and filter suppliers consistently before applying client-side pagination. */
export function filterSuppliers<T extends SupplierDirectoryRecord>(
  suppliers: readonly T[],
  filters: SupplierDirectoryFilters,
): T[] {
  const visible = suppliers.filter((supplier) => {
    const validEmail = isSupplierEmail(supplier.email)
    const hasPhone = Boolean(supplier.phone.trim())
    return (
      fuzzySearch(filters.query, supplier.name, supplier.email, supplier.phone) &&
      (filters.email === 'all' || (filters.email === 'valid' ? validEmail : !validEmail)) &&
      (filters.phone === 'all' || (filters.phone === 'present' ? hasPhone : !hasPhone))
    )
  })

  const direction = filters.sort === 'name-asc' ? 1 : -1
  return visible.sort(
    (left, right) => direction * left.name.localeCompare(right.name, 'es', { numeric: true }),
  )
}
