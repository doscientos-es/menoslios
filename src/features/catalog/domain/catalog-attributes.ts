import type {
  CatalogAttributeType,
  CatalogAttributeValue,
} from '@/shared/domain/catalog-attributes'

export const catalogAttributeTypes = [
  { value: 'text', label: 'Texto' },
  { value: 'number', label: 'Número' },
  { value: 'boolean', label: 'Sí o no' },
  { value: 'list', label: 'Lista (separada por punto y coma)' },
  { value: 'url', label: 'Enlace web' },
] as const satisfies readonly { value: CatalogAttributeType; label: string }[]

export type CatalogAttribute = { id: string; label: string; type: CatalogAttributeType }

export function parseCatalogAttribute(
  raw: string,
  type: CatalogAttributeType,
): CatalogAttributeValue | undefined {
  const value = raw.trim()
  if (!value) return undefined

  if (type === 'number') {
    // Decimal comma, and optional units such as "20 mm". No ambiguous thousands separators.
    const match = /^([+-]?\d+(?:[.,]\d+)?)(?:\s+(?:mm|cm|m|kg|g))?$/i.exec(value)
    const result = Number(match?.[1]?.replace(',', '.'))
    if (!Number.isFinite(result) || Math.abs(result) > 1e12)
      throw new Error('Introduce un número válido.')
    return result
  }

  if (type === 'boolean') {
    const normalized = value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
    if (['si', 'true', '1', 'yes', 'verdadero', 'x'].includes(normalized)) return true
    if (['no', 'false', '0', 'falso'].includes(normalized)) return false
    throw new Error('Indica «Sí» o «No».')
  }

  if (type === 'list') {
    const values = [
      ...new Set(
        value
          .split(';')
          .map((part) => part.trim())
          .filter(Boolean),
      ),
    ]
    if (values.length > 30 || values.some((part) => part.length > 120))
      throw new Error('Usa hasta 30 valores de 120 caracteres, separados por punto y coma.')
    return values.length ? values : undefined
  }

  if (type === 'url') {
    if (value.length > 2048 || !/^https?:\/\//i.test(value))
      throw new Error('Introduce un enlace http o https.')
    try {
      const parsed = new URL(value)
      if (!parsed.hostname || parsed.username || parsed.password || /\s/.test(value))
        throw new Error()
      return value
    } catch {
      throw new Error('Introduce un enlace http o https válido.')
    }
  }

  if (value.length > 500) throw new Error('El texto supera los 500 caracteres.')
  return value
}

export function displayCatalogAttribute(value: CatalogAttributeValue | undefined): string {
  if (value === undefined) return ''
  if (typeof value === 'boolean') return value ? 'Sí' : 'No'
  if (Array.isArray(value)) return value.join('; ')
  if (typeof value === 'number') return String(value).replace('.', ',')
  return value
}
