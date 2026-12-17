import { ledgerVatSummary } from '@/shared/domain/csv'
import { ledgerNetCents } from '@/shared/domain/estimate'
import { monthlySeries } from '@/shared/domain/stats'
import type { LedgerEntry } from '@/shared/domain/types'
import { calendarDate } from '@/shared/lib/date-range'

import { ledgerQuarterEnd, type LedgerQuarter, type LedgerRange } from './ledger-quarter'

export function ledgerSummaryData(
  entries: LedgerEntry[],
  quarter: LedgerQuarter | null,
  range?: LedgerRange,
  fiscal = entries,
) {
  let income = 0
  let expenses = 0
  let salesBase = 0
  let purchasesBase = 0
  const bases = entries.map((entry) => {
    const base = ledgerNetCents(entry)
    if (entry.kind === 'income') {
      income += entry.amountCents
      salesBase += base
    } else {
      expenses += entry.amountCents
      purchasesBase += base
    }
    return { date: entry.date, category: entry.category, kind: entry.kind, amountCents: base }
  })
  const result = salesBase - purchasesBase
  const bounded = Boolean(quarter || range?.from || range?.to)
  const first =
    range?.from ||
    (bounded &&
      entries.reduce((date, entry) => (!date || entry.date < date ? entry.date : date), ''))
  const last =
    range?.to ||
    (bounded && entries.reduce((date, entry) => (entry.date > date ? entry.date : date), ''))
  const end = quarter ? ledgerQuarterEnd(quarter) : last ? calendarDate(last) : undefined
  const start = first ? calendarDate(first) : undefined
  const months = quarter
    ? 3
    : start && end
      ? (end.getFullYear() - start.getFullYear()) * 12 + end.getMonth() - start.getMonth() + 1
      : 12
  return {
    entries,
    bases,
    quarter,
    bounded,
    series: monthlySeries(bases, Math.min(36, months), end),
    income,
    expenses,
    salesBase,
    purchasesBase,
    result,
    margin: salesBase > 0 ? result / salesBase : null,
    vat: ledgerVatSummary(fiscal),
    reviewCount: fiscal.filter((entry) => entry.supplierFiscal?.taxState === 'review').length,
  }
}
