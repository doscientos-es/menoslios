import { z } from 'zod'

import { formLimits } from '@/shared/domain/form-limits'

export const ledgerTabs = ['resumen', 'apuntes', 'recibidas', 'iva', 'calendario'] as const

// Keep old links from search and dashboards working.
export type LedgerTab = (typeof ledgerTabs)[number] | 'ingresos' | 'gastos'

export type LedgerSearch = {
  tab?: LedgerTab
  q?: string
  purchase?: true
  nuevo?: 'expense' | 'income' | 'supplier'
  project?: string
  from?: string
  to?: string
  category?: string
  counterparty?: string
  kind?: 'income' | 'expense'
}

const date = z
  .string()
  .date()
  .refine((value) => value[0] !== '0')

export function validateLedgerSearch(search: Record<string, unknown>): LedgerSearch {
  const project = z.string().uuid().safeParse(search.project)
  const tab =
    search.tab === 'proyectos'
      ? 'apuntes'
      : search.tab === 'ingresos' || search.tab === 'gastos'
        ? search.tab
        : ledgerTabs.find((candidate) => candidate === search.tab)
  const q = typeof search.q === 'string' ? search.q.trim().slice(0, formLimits.searchQuery) : ''
  const from = date.safeParse(search.from)
  const to = date.safeParse(search.to)
  const inLedger = tab !== 'recibidas' && tab !== 'calendario'
  return {
    ...(tab ? { tab } : {}),
    ...((inLedger || (tab === 'recibidas' && search.nuevo === 'supplier')) && project.success
      ? { project: project.data }
      : {}),
    ...(inLedger && q ? { q } : {}),
    ...(inLedger && from.success ? { from: from.data } : {}),
    ...(inLedger && to.success ? { to: to.data } : {}),
    ...(inLedger &&
    typeof search.category === 'string' &&
    search.category &&
    search.category.length <= formLimits.ledgerCategory
      ? { category: search.category }
      : {}),
    ...(inLedger &&
    typeof search.counterparty === 'string' &&
    search.counterparty &&
    search.counterparty.length <= 200
      ? { counterparty: search.counterparty }
      : {}),
    ...(inLedger && (search.kind === 'expense' || search.kind === 'income')
      ? { kind: search.kind }
      : {}),
    ...(tab === 'recibidas' && search.nuevo === 'supplier' ? { nuevo: 'supplier' as const } : {}),
    ...(search.purchase === true ? { purchase: true as const } : {}),
    ...(tab === 'apuntes' &&
    search.purchase !== true &&
    (search.nuevo === 'expense' || search.nuevo === 'income')
      ? { nuevo: search.nuevo }
      : {}),
  }
}
