import { readRenamedPreference } from '@/shared/lib/renamed-preference-storage'

export type TableColumn = {
  id: string
  label: string
  required?: boolean
  defaultHidden?: boolean
  available?: boolean
  headClassName?: string
}

export type ColumnPreferences = { order: string[]; hidden: string[] }

/** Reconcile stored preferences with the current schema, including newly added columns. */
export function resolveColumnPreferences(
  columns: readonly TableColumn[],
  value: unknown,
): ColumnPreferences {
  const saved = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const ids = columns.map((column) => column.id)
  const order = Array.isArray(saved.order)
    ? saved.order.filter((id): id is string => typeof id === 'string' && ids.includes(id))
    : []
  const unique = [...new Set(order)]
  const hidden = Array.isArray(saved.hidden)
    ? saved.hidden.filter(
        (id): id is string =>
          typeof id === 'string' && columns.some((column) => column.id === id && !column.required),
      )
    : []
  return {
    order: [...unique, ...ids.filter((id) => !unique.includes(id))],
    hidden: [
      ...new Set([
        ...hidden,
        ...columns
          .filter(
            (column) => column.defaultHidden && !column.required && !unique.includes(column.id),
          )
          .map((column) => column.id),
      ]),
    ],
  }
}

/** Move among available columns without discarding preferences for temporarily unavailable ones. */
export function moveTableColumn(
  preferences: ColumnPreferences,
  id: string,
  direction: -1 | 1,
  available: readonly string[],
): ColumnPreferences {
  const visibleOrder = preferences.order.filter((item) => available.includes(item))
  const target = visibleOrder[visibleOrder.indexOf(id) + direction]
  if (!target || !available.includes(id)) return preferences
  const order = [...preferences.order]
  const fromIndex = order.indexOf(id)
  const targetIndex = order.indexOf(target)
  order[fromIndex] = target
  order[targetIndex] = id
  return { ...preferences, order }
}

export function readColumnPreferences(
  key: string,
  columns: readonly TableColumn[],
): ColumnPreferences {
  return resolveColumnPreferences(columns, readColumnPreferenceSnapshot(key))
}

export function readColumnPreferenceSnapshot(key: string): unknown {
  try {
    const raw =
      typeof window === 'undefined' ? null : readRenamedPreference(window.localStorage, key)
    return raw ? (JSON.parse(raw) as unknown) : null
  } catch {
    return null
  }
}

export function writeColumnPreferences(key: string, preferences: ColumnPreferences): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(key, JSON.stringify(preferences))
  } catch {
    // Storage may be blocked; the current session remains usable.
  }
}
