import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'

import { formatEuros } from '@/shared/domain/money'
import type { SupplierLedgerFiscal } from '@/shared/domain/supplier-tax'
import type { LedgerEntry } from '@/shared/domain/types'

import { calendarItems, type ScheduledPayment } from '../domain/payment-calendar'
import { EntryDetails, EntryTrigger } from './ledger-entry-drawer'

const expense: LedgerEntry = {
  id: 'one',
  tenantId: 'tenant',
  kind: 'expense',
  date: '2026-11-04',
  paidOn: '2099-12-10',
  concept: 'Material eléctrico',
  category: 'Compras',
  counterpartyName: 'Proveedor Norte',
  documentNumber: 'F-25',
  counterpartyTaxId: 'TEST-123',
  amountCents: 12100,
  vatRate: 21,
  estimateId: null,
  milestoneId: null,
}
it('exposes an accessible action and separates the invoice and payment dates', () => {
  const trigger = renderToStaticMarkup(<EntryTrigger entry={expense} onOpen={() => undefined} />)
  expect(trigger).toContain('aria-haspopup="dialog"')
  expect(trigger).toContain('Ver detalle de Material eléctrico')
  const body = renderToStaticMarkup(<EntryDetails entry={expense} project="Obra centro" />)
  for (const label of [
    'Proveedor Norte',
    'TEST-123',
    'F-25',
    'Obra centro',
    '4 de noviembre de 2026',
    'Pago previsto',
    '10 de diciembre de 2099',
    '100,00',
    '21,00',
    '121,00',
  ])
    expect(body).toContain(label)
})
it('uses the payment linked from the calendar and leaves missing dates explicit', () => {
  const entry = { ...expense, paidOn: null }
  expect(renderToStaticMarkup(<EntryDetails entry={entry} />)).toContain('Sin fecha registrada')
  expect(renderToStaticMarkup(<EntryDetails entry={entry} paidOn="2026-12-03" />)).toContain(
    '3 de diciembre de 2026',
  )
})

it('uses the calendar civil date at midnight and leaves explicitly scheduled payments pending', () => {
  // At 23:30 UTC on December 31, the Canary browser is still on December 31.
  const entry = { ...expense, amountCents: 5500, paidOn: '2027-01-01' }
  const manual = {
    id: entry.id,
    concept: entry.concept,
    counterparty_name: null,
    paid_on: entry.paidOn,
    amount_cents: entry.amountCents,
  }
  const pending: ScheduledPayment = {
    id: 'scheduled',
    tenant_id: entry.tenantId,
    concept: 'Pago sin liquidar',
    supplier: '',
    category: '',
    amount_cents: 3000,
    vat_rate: 0,
    due_date: '2027-01-01',
    status: 'pending',
    paid_on: null,
    ledger_entry_id: null,
  }
  for (const [today, paid] of [
    ['2026-12-31', false],
    ['2027-01-01', true],
  ] as const) {
    const items = calendarItems([], [pending], { expenses: [manual] }, today)
    expect(items.find((item) => item.source === 'manual')?.paid).toBe(paid)
    expect(items.find((item) => item.id === pending.id)?.paid).toBe(false)
    const body = renderToStaticMarkup(<EntryDetails entry={entry} today={today} />)
    expect(body).toContain(paid ? 'Fecha de pago' : 'Pago previsto')
    expect(body).not.toContain(paid ? 'Pago previsto' : 'Fecha de pago')
  }
  expect(
    renderToStaticMarkup(<EntryDetails entry={entry} today="2026-12-31" paymentRecorded />),
  ).toContain('Fecha de pago')
})

const reverseFiscal: SupplierLedgerFiscal = {
  country: 'ES',
  rows: [],
  taxPeriod: '2026-11',
  taxState: 'recorded',
  baseCents: 10000,
  supportedCents: 2100,
  selfAssessedCents: 2100,
  customsVatCents: 0,
  deductibleCents: 2100,
  economicCents: 10000,
  grossCents: 10000,
  payableCents: 10000,
  withholdingCents: 0,
  surchargeCents: 0,
}

it.each([
  ['IVA autorrepercutido', reverseFiscal],
  ['IVA de aduanas', { ...reverseFiscal, selfAssessedCents: 0, customsVatCents: 2100 }],
] as const)('separates %s from the supplier invoice total', (label, supplierFiscal) => {
  const entry = { ...expense, amountCents: supplierFiscal.grossCents, supplierFiscal }
  const body = renderToStaticMarkup(<EntryDetails entry={entry} />)
  const [total, externalVat] = body.split('IVA no incluido en el total de la factura')
  expect(total).toContain('<dt>IVA en factura</dt><dd>' + formatEuros(0))
  expect(total).toContain('<dt>Total factura</dt><dd>' + formatEuros(10000))
  expect(total).not.toContain(formatEuros(2100))
  expect(externalVat).toContain('<dt>' + label + '</dt><dd>' + formatEuros(2100))
})

it('shows surcharges in the gross and subtracts withholding only from the amount payable', () => {
  const supplierFiscal: SupplierLedgerFiscal = {
    ...reverseFiscal,
    selfAssessedCents: 0,
    surchargeCents: 520,
    withholdingCents: 1500,
    grossCents: 12620,
    economicCents: 10520,
    payableCents: 11120,
  }
  const entry = { ...expense, amountCents: supplierFiscal.grossCents, supplierFiscal }
  const body = renderToStaticMarkup(<EntryDetails entry={entry} />)
  for (const [label, cents] of [
    ['IVA en factura', 2100],
    ['Recargo de equivalencia', 520],
    ['Total factura', 12620],
    ['Retención', -1500],
    ['Importe a pagar', 11120],
  ] as const) {
    expect(body).toContain('<dt>' + label + '</dt><dd>' + formatEuros(cents))
  }
  expect(body).not.toContain('IVA no incluido en el total')
})
