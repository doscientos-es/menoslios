import { calendarDate, dateValue, moveDays, moveMonths } from '@/shared/lib/date-range'

export type IssuePeriod = { desde?: string; hasta?: string }

export function invoiceIssueDate(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return
  if (value.startsWith('0000-') || dateValue(calendarDate(value)) !== value) return
  return value
}

export function invoiceIssueQuarter(value: string): string | undefined {
  if (!invoiceIssueDate(value)) return
  return `${value.slice(0, 4)}-T${Math.ceil(Number(value.slice(5, 7)) / 3)}`
}

export function invoiceQuarterPeriod(quarter: string): IssuePeriod {
  const match = /^(\d{4})-T([1-4])$/.exec(quarter)
  if (!match || match[1] === '0000') return {}
  const month = String((Number(match[2]) - 1) * 3 + 1).padStart(2, '0')
  const desde = `${match[1]}-${month}-01`
  return { desde, hasta: moveDays(moveMonths(desde, 3), -1) }
}

export function invoiceQuarterOptions(dates: readonly string[], today: string) {
  const thisQuarter = invoiceIssueQuarter(today)
  const previousQuarter = invoiceIssueQuarter(
    moveDays(invoiceQuarterPeriod(thisQuarter ?? '').desde ?? today, -1),
  )
  const values = [...dates.map(invoiceIssueQuarter), thisQuarter, previousQuarter]
  return [...new Set(values.filter((value): value is string => Boolean(value)))]
    .sort((a, b) => b.localeCompare(a))
    .map((value) => ({
      value,
      label: `T${value.at(-1)} ${value.slice(0, 4)}`,
    }))
}

export function isReversedIssuePeriod({ desde, hasta }: IssuePeriod): boolean {
  return Boolean(desde && hasta && desde > hasta)
}

export function matchesInvoiceIssuePeriod(issuedAt: string, period: IssuePeriod): boolean {
  const { desde, hasta } = period
  if (!desde && !hasta) return true
  return (
    !isReversedIssuePeriod(period) &&
    invoiceIssueDate(issuedAt) !== undefined &&
    (!desde || issuedAt >= desde) &&
    (!hasta || issuedAt <= hasta)
  )
}
