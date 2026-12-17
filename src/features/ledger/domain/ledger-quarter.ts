import type { LedgerEntry } from '@/shared/domain/types'
import { monthDateRange, moveDays, moveMonths } from '@/shared/lib/date-range'

export type LedgerQuarter = { year: number; quarter: number }

const quarterLabels = ['ene–mar', 'abr–jun', 'jul–sep', 'oct–dic']

export function ledgerQuarterOptions(years: number[], currentYear = new Date().getFullYear()) {
  return [...new Set([currentYear, ...years])]
    .sort((a, b) => b - a)
    .flatMap((year) =>
      [4, 3, 2, 1].map((quarter) => ({
        year,
        quarter,
        value: `${year}-T${quarter}`,
        label: `T${quarter} ${year} · ${quarterLabels[quarter - 1]}`,
      })),
    )
}

export function ledgerQuarterEnd({ year, quarter }: LedgerQuarter) {
  return new Date(year, quarter * 3 - 1, 1)
}

export type LedgerRange = { from: string; to: string }

export function quarterRange({ year, quarter }: LedgerQuarter): LedgerRange {
  const from = `${year}-${String((quarter - 1) * 3 + 1).padStart(2, '0')}-01`
  return { from, to: moveDays(moveMonths(from, 3), -1) }
}

type LedgerPeriod = LedgerRange & { value: string; label: string; fiscalQuarter?: LedgerQuarter }

export function ledgerPeriods(entries: LedgerEntry[], today: string): LedgerPeriod[] {
  const current = Number(today.slice(0, 4))
  const years = new Set([current, current - 1])
  for (const entry of entries) {
    for (const date of [entry.date, entry.supplierFiscal?.taxPeriod]) {
      if (date && /^[1-9]\d{3}-/.test(date)) years.add(Number(date.slice(0, 4)))
    }
  }
  return [
    { value: 'all', label: 'Todo el historial', from: '', to: '' },
    { value: 'month', label: 'Este mes', ...monthDateRange(today) },
    { value: 'previous', label: 'Mes anterior', ...monthDateRange(moveMonths(today, -1)) },
    ...[...years]
      .sort((a, b) => b - a)
      .map((year) => ({
        value: String(year),
        label: `Año ${year}`,
        from: `${year}-01-01`,
        to: `${year}-12-31`,
      })),
    ...ledgerQuarterOptions([...years], current).map((option) => ({
      value: option.value,
      label: option.label,
      fiscalQuarter: { year: option.year, quarter: option.quarter },
      ...quarterRange(option),
    })),
  ]
}

// Supplier invoices can be posted in a different VAT period from their entry date.
export function ledgerScope(entries: LedgerEntry[], { from, to }: LedgerRange) {
  const includes = (date: string) => (!from || date >= from) && (!to || date <= to)
  if (!from && !to) return { book: entries, fiscal: entries }
  return {
    book: entries.filter((entry) => includes(entry.date)),
    fiscal: entries.filter((entry) => {
      const period = entry.supplierFiscal?.taxPeriod
      // A monthly allocation has no day; include it when the selected range overlaps it.
      if (period?.length === 7)
        return (!from || period >= from.slice(0, 7)) && (!to || period <= to.slice(0, 7))
      return includes(period ?? entry.date)
    }),
  }
}

export function ledgerEntriesInQuarter(entries: LedgerEntry[], { year, quarter }: LedgerQuarter) {
  const yearPrefix = `${year}-`
  return entries.filter(
    ({ date }) =>
      date.startsWith(yearPrefix) && Math.ceil(Number(date.slice(5, 7)) / 3) === quarter,
  )
}
