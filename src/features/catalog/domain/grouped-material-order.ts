import type { SupplierOrderLine } from './supplier-order'

type OrderInput = SupplierOrderLine & {
  supplierId: string | null
  reason: 'insufficient' | 'unit_mismatch'
  catalogId: string | null
  estimateNumber: string | undefined
}

type OrderGroup = {
  supplierId: string
  estimateNumbers: string[]
  lines: SupplierOrderLine[]
}

const decimal = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 3 })

/** Only identical item, supplier, SKU and unit may be added; never infer conversions from a label. */
export function groupMaterialOrders(items: readonly OrderInput[]) {
  const groups = new Map<
    string,
    { value: OrderGroup; refs: Set<string>; indexed: Map<string, SupplierOrderLine> }
  >()
  let excluded = 0

  for (const item of items) {
    const { supplierId, reason, catalogId, estimateNumber, name, sku, unit, missingQuantity } = item
    if (
      !supplierId ||
      reason !== 'insufficient' ||
      !unit.trim() ||
      !Number.isFinite(missingQuantity) ||
      missingQuantity <= 0
    ) {
      excluded++
      continue
    }
    let group = groups.get(supplierId)
    if (!group) {
      group = {
        value: { supplierId, estimateNumbers: [], lines: [] },
        refs: new Set(),
        indexed: new Map(),
      }
      groups.set(supplierId, group)
    }
    if (estimateNumber) group.refs.add(estimateNumber)
    const key = catalogId ? JSON.stringify([catalogId, sku, unit.trim()]) : null
    const existing = key ? group.indexed.get(key) : undefined
    const added = existing
      ? Math.round(existing.missingQuantity * 1_000) + Math.round(missingQuantity * 1_000)
      : 0
    if (existing && Number.isSafeInteger(added)) {
      existing.missingQuantity = added / 1_000
    } else {
      const line = { name, sku, unit: unit.trim(), missingQuantity }
      group.value.lines.push(line)
      if (key) group.indexed.set(key, line)
    }
  }
  return {
    groups: [...groups.values()].map(({ value, refs }) => ({
      ...value,
      estimateNumbers: [...refs].sort((a, b) => a.localeCompare(b, 'es', { numeric: true })),
    })),
    excluded,
  }
}

// The supplier gets only product fields. Internal estimate references remain in the UI.
export function groupedMaterialOrderText(
  supplier: string,
  company: string,
  lines: readonly SupplierOrderLine[],
) {
  const clean = (value: string) => value.replace(/\s+/g, ' ').trim()
  return [
    `Hola ${clean(supplier)},`,
    '',
    'Necesitamos el siguiente material:',
    ...lines.map(
      (line) =>
        `- ${clean(line.name)}${line.sku ? ` (ref. ${clean(line.sku)})` : ''}: ${decimal.format(line.missingQuantity)} ${clean(line.unit)}`,
    ),
    '',
    '¿Nos confirmas disponibilidad, precio y plazo de entrega?',
    '',
    clean(company),
  ].join('\n')
}
