import { z } from 'zod'

export const ledgerTabs = [
  'resumen',
  'apuntes',
  'iva',
  'calendario',
] as const

// Keep old links from search and dashboards working.
export type LedgerTab = (typeof ledgerTabs)[number] | 'ingresos' | 'gastos'

export function validateLedgerSearch(search: Record<string, unknown>): {
  tab?: LedgerTab
  q?: string
  purchase?: true
  nuevo?: 'expense' | 'income'
  project?: string
} {
  const project = z.string().uuid().safeParse(search.project)
  const tab =
    search.tab === 'proyectos'
      ? 'apuntes'
      : search.tab === 'ingresos' || search.tab === 'gastos'
      ? search.tab
      : ledgerTabs.find((candidate) => candidate === search.tab)
  const q = typeof search.q === 'string' ? search.q.trim().slice(0, 120) : ''
  return {
    ...(tab ? { tab } : {}),
    ...(tab === 'apuntes' && project.success ? { project: project.data } : {}),
    ...(q ? { q } : {}),
    ...(search.purchase === true ? { purchase: true as const } : {}),
    ...(tab === 'apuntes' &&
    search.purchase !== true &&
    (search.nuevo === 'expense' || search.nuevo === 'income')
      ? { nuevo: search.nuevo }
      : {}),
  }
}
