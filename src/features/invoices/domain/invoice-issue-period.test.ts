import { describe, expect, it } from 'vitest'

import {
  invoiceIssueDate,
  invoiceQuarterOptions,
  invoiceQuarterPeriod,
  matchesInvoiceIssuePeriod,
} from './invoice-issue-period'

describe('periodo de emisión de facturas', () => {
  it('incluye ambos límites del trimestre y no convierte la fecha local a UTC', () => {
    const period = invoiceQuarterPeriod('2026-T4')
    expect(period).toEqual({ desde: '2026-10-01', hasta: '2026-12-31' })
    expect(matchesInvoiceIssuePeriod('2026-10-01', period)).toBe(true)
    expect(matchesInvoiceIssuePeriod('2026-12-31', period)).toBe(true)
    expect(matchesInvoiceIssuePeriod('2027-01-01', period)).toBe(false)
  })

  it('permite un límite abierto pero no devuelve facturas para intervalos invertidos', () => {
    expect(matchesInvoiceIssuePeriod('2026-02-01', { hasta: '2026-02-01' })).toBe(true)
    expect(matchesInvoiceIssuePeriod('2026-01-31', { desde: '2026-02-01' })).toBe(false)
    expect(
      matchesInvoiceIssuePeriod('2026-02-02', { desde: '2026-03-01', hasta: '2026-02-01' }),
    ).toBe(false)
    expect(matchesInvoiceIssuePeriod('desconocida', { desde: '2026-02-01' })).toBe(false)
  })

  it('rechaza fechas inexistentes pero conserva el 29 de febrero bisiesto', () => {
    expect(invoiceIssueDate('2026-02-29')).toBeUndefined()
    expect(invoiceIssueDate('2028-02-29')).toBe('2028-02-29')
    expect(invoiceIssueDate('2026-04-31')).toBeUndefined()
    expect(invoiceIssueDate('2026-01-01T00:00:00Z')).toBeUndefined()
  })

  it('ofrece los trimestres con datos, el actual y el anterior sin duplicarlos', () => {
    expect(invoiceQuarterOptions(['2025-03-01', '2026-12-01', '2025-02-01'], '2027-01-01')).toEqual(
      [
        { value: '2027-T1', label: 'T1 2027' },
        { value: '2026-T4', label: 'T4 2026' },
        { value: '2025-T1', label: 'T1 2025' },
      ],
    )
  })
})
