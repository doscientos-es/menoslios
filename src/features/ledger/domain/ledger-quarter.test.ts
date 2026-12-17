import { expect, it } from 'vitest'

import type { LedgerEntry } from '@/shared/domain/types'

import {
  ledgerEntriesInQuarter,
  ledgerPeriods,
  ledgerQuarterOptions,
  ledgerScope,
  quarterRange,
} from './ledger-quarter'
import { ledgerSummaryData } from './ledger-summary-data'

function entry(date: string, kind: LedgerEntry['kind'], amountCents: number): LedgerEntry {
  return {
    id: date,
    tenantId: 'test',
    date,
    kind,
    category: kind === 'expense' ? 'Materiales' : 'Servicios',
    concept: date,
    amountCents,
    vatRate: 21,
    estimateId: null,
    milestoneId: null,
  }
}

it('offers every quarter in the current year and years with entries, without duplicates', () => {
  const options = ledgerQuarterOptions([2024, 2024, 2026], 2026)
  expect(options.map(({ value }) => value)).toEqual([
    '2026-T4',
    '2026-T3',
    '2026-T2',
    '2026-T1',
    '2024-T4',
    '2024-T3',
    '2024-T2',
    '2024-T1',
  ])
  expect(options[2]?.label).toBe('T2 2026 · abr–jun')
  expect(ledgerQuarterOptions([], 2026)).toHaveLength(4)
})

it('uses calendar quarter boundaries for totals, VAT, categories and the monthly chart', () => {
  const quarter = { year: 2026, quarter: 2 }
  const entries = ledgerEntriesInQuarter(
    [
      entry('2025-04-01', 'income', 12100),
      entry('2026-03-31', 'expense', 12100),
      entry('2026-04-01', 'income', 24200),
      entry('2026-06-30', 'expense', 12100),
      entry('2026-07-01', 'income', 12100),
    ],
    quarter,
  )
  const summary = ledgerSummaryData(entries, quarter)

  expect(summary.income).toBe(24200)
  expect(summary.expenses).toBe(12100)
  expect(summary.vat).toEqual({ collected: 4200, paid: 2100 })
  expect(summary.series.map(({ key, income, expense }) => [key, income, expense])).toEqual([
    ['2026-04', 20000, 0],
    ['2026-05', 0, 0],
    ['2026-06', 0, 10000],
  ])
})

it('uses calendar months even in leap years and includes both ends of the range', () => {
  const periods = ledgerPeriods([], '2024-03-31')
  const feb = { from: '2024-02-01', to: '2024-02-29' }
  expect(periods.find((p) => p.value === 'previous')).toMatchObject(feb)
  const days = ['2024-01-31', feb.from, feb.to, '2024-03-01']
  const { book } = ledgerScope(
    days.map((day) => entry(day, 'expense', 100)),
    feb,
  )
  expect(book.map((row) => row.date)).toEqual([feb.from, feb.to])
  expect(ledgerSummaryData(book, null, feb).series.map((m) => m.key)).toEqual(['2024-02'])
})

it('separates VAT from margin, reversing refunds and credit notes with mixed rates', () => {
  const credit = {
    ...entry('2026-04-01', 'expense', -2310),
    vatBreakdown: [
      { rate: 21, baseCents: 1000, vatCents: 210 },
      { rate: 10, baseCents: 1000, vatCents: 100 },
    ],
  }
  const result = ledgerSummaryData(
    [
      entry(credit.date, 'income', 12100),
      entry(credit.date, 'income', -2420),
      entry(credit.date, 'expense', 7260),
      credit,
    ],
    null,
  )
  expect(result).toMatchObject({
    salesBase: 8000,
    purchasesBase: 4000,
    result: 4000,
    margin: 0.5,
    vat: { collected: 1680, paid: 950 },
  })
  expect(ledgerSummaryData([credit], null).margin).toBeNull()
})

it('uses the tax period and deductible VAT for suppliers, not the invoice date or gross VAT', () => {
  const invoice = {
    ...entry('2025-12-31', 'expense', 12100),
    supplierFiscal: {
      taxPeriod: '2026-01',
      taxState: 'recorded' as const,
      country: 'ES',
      rows: [],
      baseCents: 10000,
      supportedCents: 2100,
      deductibleCents: 1050,
      economicCents: 11050,
      selfAssessedCents: 0,
      customsVatCents: 0,
      withholdingCents: 0,
      surchargeCents: 0,
      grossCents: 12100,
      payableCents: 12100,
    },
  }
  const q = { year: 2026, quarter: 1 }
  const { book, fiscal } = ledgerScope([invoice], quarterRange(q))
  expect(book).toEqual([])
  expect(ledgerSummaryData(book, q, undefined, fiscal).vat.paid).toBe(1050)
  expect(
    ledgerSummaryData(book, q, undefined, [
      {
        ...invoice,
        supplierFiscal: {
          ...invoice.supplierFiscal,
          taxState: 'review',
        },
      },
    ]),
  ).toMatchObject({ reviewCount: 1, vat: { paid: 0 } })
})
