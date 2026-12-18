import { describe, expect, it } from 'vitest'

import {
  calendarItems,
  calendarSummary,
  type CalendarInvoice,
  type ScheduledPayment,
} from './payment-calendar'

const invoice = (
  id: string,
  due_date: string,
  total_cents: number,
  paid_cents: number,
): CalendarInvoice => ({
  id,
  due_date,
  total_cents,
  paid_cents,
  number: id,
  concept: 'Servicio',
  document_snapshot: { client: { name: 'Cliente' } },
})
const payment = (
  id: string,
  due_date: string,
  status: ScheduledPayment['status'],
): ScheduledPayment => ({
  id,
  tenant_id: 'tenant',
  concept: 'Material',
  supplier: 'Proveedor',
  category: '',
  amount_cents: 3000,
  vat_rate: 21,
  due_date,
  status,
  paid_on: status === 'paid' ? due_date : null,
  ledger_entry_id: status === 'paid' ? 'entry' : null,
})

describe('payment calendar', () => {
  it('uses only the outstanding invoice balance and excludes paid invoices and cancelled forecasts', () => {
    const items = calendarItems(
      [invoice('partial', '2026-11-10', 10000, 2500), invoice('paid', '2026-11-10', 5000, 5000)],
      [
        payment('cancelled', '2026-11-10', 'cancelled'),
        payment('paid-expense', '2026-11-11', 'paid'),
      ],
    )
    expect(items.map((item) => item.id)).toEqual(['partial', 'paid-expense'])
    expect(items[0]).toMatchObject({ amount: 7500, party: 'Cliente' })
    expect(calendarSummary(items, '2026-11', '2026-11-20')).toMatchObject({
      income: 7500,
      expense: 0,
    })
  })

  it('summarizes the selected month separately from all overdue balances', () => {
    const items = calendarItems(
      [invoice('old', '2026-10-10', 1000, 0), invoice('today', '2026-11-04', 2000, 0)],
      [payment('late', '2026-11-03', 'pending'), payment('future', '2026-12-01', 'pending')],
    )
    const result = calendarSummary(items, '2026-11', '2026-11-04')
    expect(result.income).toBe(2000)
    expect(result.expense).toBe(3000)
    expect(result.overdue.map((item) => item.id)).toEqual(['old', 'late'])
  })
})

it('places manual and settled expenses on the payment date and counts each ledger entry once', () => {
  const entry = {
    id: 'manual',
    concept: 'Gasóleo',
    amount_cents: 5500,
    paid_on: '2026-12-20',
    counterparty_name: null,
  }
  const items = calendarItems(
    [],
    [{ ...payment('paid', '2026-11-30', 'paid'), paid_on: '2026-12-02' }],
    {
      expenses: [
        entry,
        { ...entry, id: 'entry' },
        { ...entry, id: 'missing', paid_on: null },
        { ...entry, id: 'past', paid_on: '2026-12-01' },
      ],
    },
    '2026-12-04',
  )
  expect(items.map((i) => [i.id, i.date, i.paid])).toEqual([
    ['ledger:past', '2026-12-01', true],
    ['paid', '2026-12-02', true],
    ['ledger:manual', '2026-12-20', false],
  ])
  expect(calendarSummary(items, '2026-12', '2026-12-04')).toMatchObject({
    expense: 5500,
    paid: 8500,
    overdue: [],
  })
})
it('keeps only outstanding instalments, unreversed payments and separate cash events for collections and refunds', () => {
  const settled = {
    id: 'one',
    paid_on: '2026-12-01',
    amount_cents: 3500,
    suppliers: { name: 'Taller' },
    supplier_payment_reversals: null,
  }
  const items = calendarItems([invoice('A', '2026-12-15', 5000, 3500)], [], {
    suppliers: [{ id: 'bill', supplier_name: 'Taller', number: '43', ledger_entry_id: 'linked' }],
    dues: [{ id: 'd', invoice_id: 'bill', due_date: '2026-12-08', pending_cents: 1500 }],
    settlements: [settled, { ...settled, id: 'two', supplier_payment_reversals: [{ id: 'r' }] }],
    receipts: [{ id: 'paid', invoice_id: 'A', payment_date: '2026-12-01', amount_cents: 4000 }],
    refunds: [{ id: 'returned', invoice_id: 'A', refund_date: '2026-12-03', amount_cents: 500 }],
  })
  expect(items).toHaveLength(5)
  expect(items.find((i) => i.source === 'refund')).toMatchObject({ amount: -500, invoiceId: 'A' })
  expect(calendarSummary(items, '2026-12', '2026-12-04')).toMatchObject({
    income: 1500,
    expense: 1500,
    paid: 3500,
  })
})

it('shows a supplier advance and partial refund on their cash dates without duplicating an applied instalment', () => {
  const items = calendarItems([], [], {
    suppliers: [{ id: 'bill', supplier_name: 'Taller', number: '43', ledger_entry_id: 'linked' }],
    dues: [{ id: 'settled', invoice_id: 'bill', due_date: '2026-12-10', pending_cents: 0 }],
    supplierCash: [
      { id: 'advance', kind: 'advance', effective_on: '2026-12-01', amount_cents: 5000 },
      { id: 'refund', kind: 'refund', effective_on: '2026-12-05', amount_cents: 1250 },
    ],
  })
  expect(items.map(({ date, paid, amount }) => [date, paid, amount])).toEqual([
    ['2026-12-01', true, 5000],
    ['2026-12-05', true, -1250],
  ])
  expect(calendarSummary(items, '2026-12', '2026-12-15')).toMatchObject({ paid: 3750, expense: 0 })
})
