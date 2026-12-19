export type ScheduledPayment = {
  id: string
  tenant_id: string
  concept: string
  supplier: string
  category: string
  amount_cents: number
  vat_rate: number
  due_date: string
  status: 'pending' | 'paid' | 'cancelled'
  paid_on: string | null
  ledger_entry_id: string | null
}

export type CalendarInvoice = {
  id: string
  number: string
  concept: string
  due_date: string
  total_cents: number
  paid_cents: number
  document_snapshot: { client?: { name?: string } } | null
}

export type CalendarMovements = {
  expenses: {
    id: string
    concept: string
    counterparty_name: string | null
    paid_on: string | null
    amount_cents: number
  }[]
  suppliers: { id: string; supplier_name: string; number: string; ledger_entry_id: string }[]
  dues: { id: string; invoice_id: string; due_date: string; pending_cents: number }[]
  settlements: {
    id: string
    paid_on: string
    amount_cents: number
    suppliers: { name: string } | null
    supplier_payment_reversals: { id: string } | { id: string }[] | null
  }[]
  supplierCash: {
    id: string
    kind: 'advance' | 'refund'
    effective_on: string
    amount_cents: number
  }[]
  receipts: { id: string; invoice_id: string; payment_date: string; amount_cents: number }[]
  refunds: { id: string; invoice_id: string; refund_date: string; amount_cents: number }[]
}

export type CalendarItem = {
  id: string
  kind: 'income' | 'expense'
  date: string
  concept: string
  party: string
  amount: number
  paid: boolean
  payment?: ScheduledPayment
  ledgerEntryId?: string
  invoiceId?: string
  source?: 'manual' | 'supplier' | 'refund'
}

// The work agenda is a due-date view. Accounting uses the actual cash date for paid items.
export function scheduledPaymentItems(
  payments: ScheduledPayment[],
  placement: 'due' | 'cash',
): CalendarItem[] {
  return payments
    .filter((payment) => payment.status !== 'cancelled')
    .map((payment) => ({
      id: payment.id,
      kind: 'expense',
      date:
        placement === 'cash' && payment.status === 'paid'
          ? (payment.paid_on ?? payment.due_date)
          : payment.due_date,
      concept: payment.concept,
      party: payment.supplier,
      amount: Number(payment.amount_cents),
      paid: payment.status === 'paid',
      payment,
    }))
}

export function calendarItems(
  invoices: CalendarInvoice[],
  payments: ScheduledPayment[],
  movements: Partial<CalendarMovements> = {},
  today = localToday(),
): CalendarItem[] {
  const income: CalendarItem[] = invoices.flatMap((invoice) => {
    const amount = Math.max(0, Number(invoice.total_cents) - Number(invoice.paid_cents))
    return amount > 0
      ? [
          {
            id: invoice.id,
            kind: 'income',
            date: invoice.due_date,
            concept: `${invoice.number} · ${invoice.concept}`,
            party: invoice.document_snapshot?.client?.name ?? '',
            amount,
            paid: false,
          },
        ]
      : []
  })
  const expense = scheduledPaymentItems(payments, 'cash')

  const linked = new Set(payments.map((p) => p.ledger_entry_id))
  const suppliers = new Map(movements.suppliers?.map((row) => [row.id, row]))
  for (const supplier of suppliers.values()) linked.add(supplier.ledger_entry_id)
  for (const entry of movements.expenses ?? []) {
    if (!entry.paid_on || linked.has(entry.id)) continue
    expense.push({
      id: 'ledger:' + entry.id,
      kind: 'expense',
      source: 'manual',
      ledgerEntryId: entry.id,
      date: entry.paid_on,
      concept: entry.concept,
      party: entry.counterparty_name ?? '',
      amount: Number(entry.amount_cents),
      paid: !isManualPaymentPending(entry.paid_on, today),
    })
  }
  for (const due of movements.dues ?? []) {
    const bill = suppliers.get(due.invoice_id)
    if (!bill || Number(due.pending_cents) <= 0) continue
    expense.push({
      id: 'due:' + due.id,
      kind: 'expense',
      source: 'supplier',
      date: due.due_date,
      concept: 'Factura ' + bill.number,
      party: bill.supplier_name,
      amount: Number(due.pending_cents),
      paid: false,
    })
  }
  for (const settlement of movements.settlements ?? []) {
    const reversal = settlement.supplier_payment_reversals
    if (Array.isArray(reversal) ? reversal.length : reversal) continue
    expense.push({
      id: 'supplier:' + settlement.id,
      kind: 'expense',
      source: 'supplier',
      date: settlement.paid_on,
      concept: settlement.suppliers?.name || 'Pago a proveedor',
      party: '',
      amount: Number(settlement.amount_cents),
      paid: true,
    })
  }
  for (const movement of movements.supplierCash ?? []) {
    const refund = movement.kind === 'refund'
    expense.push({
      id: 'supplier-cash:' + movement.id,
      kind: 'expense',
      source: refund ? 'refund' : 'supplier',
      date: movement.effective_on,
      concept: refund ? 'Devolución de proveedor' : 'Anticipo a proveedor',
      party: '',
      amount: (refund ? -1 : 1) * Number(movement.amount_cents),
      paid: true,
    })
  }
  const byId = new Map(invoices.map((i) => [i.id, i]))
  for (const row of [...(movements.receipts ?? []), ...(movements.refunds ?? [])]) {
    const invoice = byId.get(row.invoice_id)
    if (!invoice) continue
    const refund = 'refund_date' in row
    income.push({
      id: (refund ? 'refund:' : 'receipt:') + row.id,
      invoiceId: invoice.id,
      kind: 'income',
      ...(refund ? { source: 'refund' as const } : {}),
      date: refund ? row.refund_date : row.payment_date,
      concept: invoice.number + ' · ' + invoice.concept,
      party: invoice.document_snapshot?.client?.name ?? '',
      amount: (refund ? -1 : 1) * Number(row.amount_cents),
      paid: true,
    })
  }
  return [...income, ...expense].sort(
    (a, b) => a.date.localeCompare(b.date) || a.concept.localeCompare(b.concept),
  )
}

export function calendarSummary(items: CalendarItem[], month: string, today: string) {
  const monthly = items.filter((item) => item.date.startsWith(month) && !item.paid)
  const overdue = items.filter((item) => item.date < today && !item.paid)
  return {
    income: monthly
      .filter((item) => item.kind === 'income')
      .reduce((sum, item) => sum + item.amount, 0),
    expense: monthly
      .filter((item) => item.kind === 'expense')
      .reduce((sum, item) => sum + item.amount, 0),
    paid: items
      .filter((item) => item.date.startsWith(month) && item.paid && item.kind === 'expense')
      .reduce((total, item) => total + item.amount, 0),
    overdue,
  }
}

/** Manual expenses infer status by date; explicitly scheduled payments retain their status. */
export function isManualPaymentPending(paymentDate: string, today: string): boolean {
  return paymentDate > today
}

/** Local calendar date, not UTC: a late evening must not become tomorrow. */
export function localToday(): string {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
