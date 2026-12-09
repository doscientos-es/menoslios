import type { LedgerEntry } from '@/shared/domain/types'

export type ProjectTarget = {
  id: string
  kind: 'work' | 'contract'
  status: string
}

export type AccountingProject = {
  id: string
  title: string
  number: string
  clientName: string
  targets: ProjectTarget[]
}

export type ProjectIncome = {
  id: string
  number: string
  concept: string
  date: string
  netCents: number
  grossCents: number
  collectedCents: number
}

export type ProjectExpense = {
  id: string
  concept: string
  date: string
  netCents: number
  source: 'Coste registrado' | 'Gasto imputado' | 'Gasto del proyecto'
  ledgerEntry?: LedgerEntry
}

export type ProjectFinancials = {
  incomes: ProjectIncome[]
  expenses: ProjectExpense[]
  costsReviewed: boolean
  hasContracts: boolean
}

export function projectIsActive(project: AccountingProject) {
  return (
    project.targets.length === 0 ||
    project.targets.some((target) =>
      target.kind === 'work'
        ? ['ready', 'scheduled', 'in_progress'].includes(target.status)
        : target.status === 'active',
    )
  )
}

export function projectProfitability(data: ProjectFinancials) {
  const billedCents = data.incomes.reduce((sum, item) => sum + item.netCents, 0)
  const collectedCents = data.incomes.reduce((sum, item) => sum + item.collectedCents, 0)
  const costCents = data.expenses.reduce((sum, item) => sum + item.netCents, 0)
  return calculateProjectProfitability({
    billedCents,
    collectedCents,
    costCents,
    hasInvoices: data.incomes.length > 0,
    hasCosts: data.expenses.length > 0,
    costsReviewed: data.costsReviewed,
    hasContracts: data.hasContracts,
  })
}

export function calculateProjectProfitability(data: {
  billedCents: number
  collectedCents: number
  costCents: number
  hasInvoices: boolean
  hasCosts: boolean
  costsReviewed: boolean
  hasContracts: boolean
}) {
  // Match the existing work review rule; contracts remain explicitly provisional.
  const calculable = data.hasInvoices && data.costsReviewed && (!data.hasContracts || data.hasCosts)
  const marginCents = calculable ? data.billedCents - data.costCents : null
  return {
    billedCents: data.billedCents,
    collectedCents: data.collectedCents,
    costCents: data.hasCosts || (data.costsReviewed && !data.hasContracts) ? data.costCents : null,
    marginCents,
    marginPercent:
      marginCents !== null && data.billedCents > 0 ? (marginCents * 100) / data.billedCents : null,
  }
}

/** Both costs and allocations use immutable reversal events. */
export function activeProjectEvents<T extends { id: string; reversal_of: string | null }>(
  rows: T[],
) {
  const reversed = new Set(rows.flatMap((row) => (row.reversal_of ? [row.reversal_of] : [])))
  return rows.filter((row) => !row.reversal_of && !reversed.has(row.id))
}
