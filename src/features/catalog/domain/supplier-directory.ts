import { fuzzySearch, normalizeSearchText } from '@/shared/domain/fuzzy-search'

import { isSupplierEmail } from './supplier-order'

export type SupplierDirectoryRecord = {
  name: string
  email: string
  phone: string
  contact_name?: string
  legal_name?: string
  tax_id?: string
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
  const taxQuery = compactTaxId(filters.query)
  const visible = suppliers.filter((supplier) => {
    const validEmail = isSupplierEmail(supplier.email)
    const hasPhone = Boolean(supplier.phone.trim())
    const matchesText = fuzzySearch(
      filters.query,
      supplier.name,
      supplier.legal_name ?? '',
      supplier.contact_name ?? '',
      supplier.email,
      supplier.phone,
    )
    const matchesTaxId = taxQuery !== '' && compactTaxId(supplier.tax_id ?? '').includes(taxQuery)
    return (
      (matchesText || matchesTaxId) &&
      (filters.email === 'all' || (filters.email === 'valid' ? validEmail : !validEmail)) &&
      (filters.phone === 'all' || (filters.phone === 'present' ? hasPhone : !hasPhone))
    )
  })

  const direction = filters.sort === 'name-asc' ? 1 : -1
  return visible.sort(
    (left, right) => direction * left.name.localeCompare(right.name, 'es', { numeric: true }),
  )
}

function compactTaxId(value: string) {
  return normalizeSearchText(value).replaceAll(' ', '')
}
