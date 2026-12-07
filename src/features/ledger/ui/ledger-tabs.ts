import { z } from 'zod'

export const ledgerTabs = ['resumen', 'apuntes', 'iva', 'calendario', 'proyectos'] as const

export type LedgerTab = (typeof ledgerTabs)[number]

export function validateLedgerSearch(search: Record<string, unknown>): {
  tab?: LedgerTab
  q?: string
  purchase?: true
  project?: string
} {
  const project = z.string().uuid().safeParse(search.project)
  const tab = ledgerTabs.find((candidate) => candidate === search.tab)
  const q = typeof search.q === 'string' ? search.q.trim().slice(0, 120) : ''
  return {
    ...(tab ? { tab } : {}),
    ...(tab === 'proyectos' && project.success ? { project: project.data } : {}),
    ...(q ? { q } : {}),
    ...(search.purchase === true ? { purchase: true as const } : {}),
  }
}
