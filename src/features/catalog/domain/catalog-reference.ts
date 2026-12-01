import { formLimits } from '@/shared/domain/form-limits'
import type { CatalogItem } from '@/shared/domain/types'

type ReferenceItem = Pick<CatalogItem, 'id' | 'sku'>

export const catalogReferenceTaken = 'Esta referencia ya está en uso en el catálogo.'

export function catalogReferenceKey(reference: string) {
  return reference.trim().toLocaleLowerCase('es')
}

export function catalogReferenceError(
  reference: string,
  catalog: readonly ReferenceItem[],
  editing?: ReferenceItem,
): string | null {
  // Historical blanks and duplicates remain editable as long as their reference is unchanged.
  if (editing?.sku === reference) return null
  const trimmed = reference.trim()
  if (!trimmed) return 'Introduce una referencia.'
  if (trimmed.length > formLimits.sku) return `La referencia supera ${formLimits.sku} caracteres.`
  if (
    catalog.some(
      (item) =>
        item.id !== editing?.id && catalogReferenceKey(item.sku) === catalogReferenceKey(trimmed),
    )
  )
    return catalogReferenceTaken
  return null
}

export function allocateCatalogReference(
  used: Set<string>,
  uuid: () => string = () => crypto.randomUUID(),
) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const reference = `ML-${uuid().replaceAll('-', '').slice(0, 16).toUpperCase()}`
    const key = catalogReferenceKey(reference)
    if (used.has(key)) continue
    used.add(key)
    return reference
  }
  throw new Error('No se pudo generar una referencia. Vuelve a intentarlo.')
}
