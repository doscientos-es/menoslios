import { z } from 'zod'

export const ledgerTabs = [
  'resumen',
  'ingresos',
  'gastos',
  'iva',
  'calendario',
  'proyectos',
  'recibidas',
] as const

// Keep old links from search and dashboards working.
export type LedgerTab = (typeof ledgerTabs)[number] | 'apuntes'

export function validateLedgerSearch(search: Record<string, unknown>): {
  tab?: LedgerTab
  q?: string
  purchase?: true
  nuevo?: 'expense' | 'income' | 'supplier'
  project?: string
} {
  const project = z.string().uuid().safeParse(search.project)
  const tab =
    search.tab === 'apuntes' ? 'apuntes' : ledgerTabs.find((candidate) => candidate === search.tab)
  const q = typeof search.q === 'string' ? search.q.trim().slice(0, 120) : ''
  return {
    ...(tab ? { tab } : {}),
    ...((tab === 'proyectos' || (tab === 'recibidas' && search.nuevo === 'supplier')) &&
    project.success
      ? { project: project.data }
      : {}),
    ...(q ? { q } : {}),
    ...(tab === 'recibidas' && search.nuevo === 'supplier' ? { nuevo: 'supplier' as const } : {}),
    ...(search.purchase === true ? { purchase: true as const } : {}),
    ...(tab === 'apuntes' &&
    search.purchase !== true &&
    (search.nuevo === 'expense' || search.nuevo === 'income')
      ? { nuevo: search.nuevo }
      : {}),
  }
}
