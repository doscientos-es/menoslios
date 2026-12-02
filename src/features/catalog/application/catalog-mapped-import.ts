import type { CatalogAttributeValues } from '@/shared/domain/catalog-attributes'
import { MAX_IMPORT_ROWS, normalizeHeader } from '@/shared/domain/table-import'
import type { CatalogItem } from '@/shared/domain/types'

import { parseCatalogAttribute, type CatalogAttribute } from '../domain/catalog-attributes'
import { catalogReferenceKey } from '../domain/catalog-reference'
import { catalogImportSchema, type CatalogInput } from './catalog-import'

export type CatalogColumnMapping = string[]
export type CatalogImportRow =
  | { kind: 'create'; line: number; values: CatalogInput }
  | { kind: 'update'; line: number; values: CatalogInput; previous: CatalogItem }
  | { kind: 'skip'; line: number; reason: string; name?: string }

const fixedColumns = catalogImportSchema.columns
const NAME = 'Nombre'
const CATEGORY = 'Categoría'
const TYPE = 'Tipo'
const UNIT = 'Unidad'
const PRICE = 'Precio'

export function catalogMappingOptions(attributes: readonly CatalogAttribute[]) {
  return [
    { value: '', label: 'No importar' },
    ...fixedColumns.map(({ label }) => ({ value: label, label })),
    ...attributes.map(({ id, label }) => ({ value: id, label: `Atributo: ${label}` })),
  ]
}

export function headerLine(rows: string[][]) {
  return rows.findIndex((row) => row.some((cell) => cell.trim()))
}

export function defaultCatalogMapping(
  headers: readonly string[],
  attributes: readonly CatalogAttribute[],
) {
  const matchers = [
    ...fixedColumns.map(({ label, aliases }) => ({
      value: label,
      names: [
        label,
        ...(aliases ?? []),
        ...(label === NAME ? ['Colección', 'Collection'] : []),
      ].map(normalizeHeader),
    })),
    ...attributes.map(({ id, label }) => ({ value: id, names: [normalizeHeader(label)] })),
  ]
  const used = new Set<string>()
  return headers.map((header) => {
    const key = normalizeHeader(header)
    const match = key && matchers.find(({ names }) => names.includes(key))
    if (!match || used.has(match.value)) return ''
    used.add(match.value)
    return match.value
  })
}

export function planCatalogMapping(
  rows: string[][],
  mapping: readonly string[],
  attributes: readonly CatalogAttribute[],
  existing: readonly CatalogItem[],
  updateExisting: boolean,
): { error: string } | { rows: CatalogImportRow[] } {
  const headerIndex = headerLine(rows)
  if (headerIndex < 0) return { error: 'El archivo está vacío.' }
  if ((rows[headerIndex]?.length ?? 0) > 80)
    return { error: 'Usa un archivo con hasta 80 columnas.' }
  const sources = new Map<string, number>()
  const byAttribute = new Map(attributes.map((a) => [a.id, a]))
  const allowed = new Set(catalogMappingOptions(attributes).map((option) => option.value))
  for (const [index, target] of mapping.entries()) {
    if (!target) continue
    if (!allowed.has(target)) return { error: 'Algún destino ya no existe. Revisa las columnas.' }
    if (sources.has(target)) return { error: 'Asigna una única columna de origen a cada destino.' }
    sources.set(target, index)
  }
  if (!sources.has(NAME)) return { error: 'Selecciona la columna que contiene el nombre.' }

  const body = rows
    .slice(headerIndex + 1)
    .map((cells, index) => ({ cells, line: headerIndex + index + 2 }))
    .filter(({ cells }) => cells.some((cell) => cell.trim()))
  if (!body.length) return { error: 'El archivo no contiene artículos.' }
  if (body.length > MAX_IMPORT_ROWS) return { error: `El archivo supera ${MAX_IMPORT_ROWS} filas.` }

  const names = new Set(existing.map((item) => normalizeCatalogName(item.name)))
  const byReference = new Map<string, CatalogItem[]>()
  for (const item of existing) {
    const key = catalogReferenceKey(item.sku)
    if (!key) continue
    const list = byReference.get(key) ?? []
    list.push(item)
    byReference.set(key, list)
  }
  const seen = new Set<string>()
  const seenNames = new Set<string>()
  const plan: CatalogImportRow[] = []

  for (const { cells, line } of body) {
    const raw = Object.fromEntries(
      [...sources].map(([key, index]) => [key, cells[index]?.trim() ?? '']),
    )
    const parsed = catalogImportSchema.parse(raw)
    if (!parsed.ok) {
      plan.push({ kind: 'skip', line, reason: parsed.error })
      continue
    }
    const { name, sku } = parsed.value
    const refKey = catalogReferenceKey(sku)
    const nameKey = normalizeCatalogName(name)
    const matches = byReference.get(refKey) ?? []
    const previous = matches[0]
    let reason = ''
    if (refKey && seen.has(refKey)) reason = 'La referencia aparece más de una vez en el archivo.'
    else if (matches.length > 1)
      reason = 'La referencia coincide con varios artículos. Corrígela antes.'
    else if (previous && !updateExisting)
      reason = 'La referencia ya existe. Activa la actualización si procede.'
    else if (!refKey && (names.has(nameKey) || seenNames.has(nameKey)))
      reason = 'Ya hay un artículo con ese nombre. Añade una referencia para identificarlo.'
    if (reason) {
      plan.push({ kind: 'skip', line, reason, name })
      continue
    }

    const customValues: CatalogAttributeValues = {}
    try {
      for (const [key, attribute] of byAttribute) {
        try {
          const value = parseCatalogAttribute(raw[key] ?? '', attribute.type)
          if (value !== undefined) customValues[key] = value
        } catch (error) {
          throw new Error(
            `${attribute.label}: ${error instanceof Error ? error.message : 'Valor inválido.'}`,
            { cause: error },
          )
        }
      }
    } catch (error) {
      plan.push({
        kind: 'skip',
        line,
        name,
        reason: error instanceof Error ? error.message : 'Atributo inválido.',
      })
      continue
    }

    if (refKey) seen.add(refKey)
    seenNames.add(nameKey)
    const values: CatalogInput = {
      ...parsed.value,
      ...(Object.keys(customValues).length ? { customAttributes: customValues } : {}),
    }
    if (!previous) {
      plan.push({ kind: 'create', line, values })
      continue
    }
    plan.push({
      kind: 'update',
      line,
      previous,
      values: {
        ...values,
        sku: previous.sku,
        category: raw[CATEGORY] ? values.category : previous.category,
        unit: raw[UNIT] ? values.unit : previous.unit,
        kind: raw[TYPE] ? values.kind : previous.kind,
        unitPriceCents: raw[PRICE] ? values.unitPriceCents : previous.unitPriceCents,
      },
    })
  }
  return { rows: plan }
}

function normalizeCatalogName(name: string) {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('es')
}

export function mappingStorageKey(tenantId: string, userId: string) {
  return `menoslios:catalog-import:v1:${tenantId}:${userId}`
}

export function rememberCatalogMapping(
  key: string,
  headers: string[],
  mapping: CatalogColumnMapping,
) {
  try {
    localStorage.setItem(key, JSON.stringify({ headers: headers.map(normalizeHeader), mapping }))
  } catch {
    // The import succeeded; private browsing may prevent saving preferences.
  }
}

export function restoreCatalogMapping(
  key: string,
  headers: string[],
  attributes: CatalogAttribute[],
): CatalogColumnMapping {
  const fallback = defaultCatalogMapping(headers, attributes)
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (!saved || typeof saved !== 'object' || !('headers' in saved) || !('mapping' in saved))
      return fallback
    const { headers: savedHeaders, mapping } = saved
    if (
      !Array.isArray(savedHeaders) ||
      !Array.isArray(mapping) ||
      mapping.length !== headers.length ||
      savedHeaders.length !== headers.length ||
      headers.some((header, i) => normalizeHeader(header) !== savedHeaders[i])
    )
      return fallback
    const allowed = new Set(catalogMappingOptions(attributes).map((option) => option.value))
    return mapping.every((value: unknown) => typeof value === 'string' && allowed.has(value))
      ? mapping
      : fallback
  } catch {
    return fallback
  }
}
