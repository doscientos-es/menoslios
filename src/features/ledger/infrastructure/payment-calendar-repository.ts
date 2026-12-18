import type { SupabaseClient } from '@supabase/supabase-js'

import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

import type {
  CalendarInvoice,
  CalendarMovements,
  ScheduledPayment,
} from '../domain/payment-calendar'

const scheduledPaymentColumns =
  'id,tenant_id,concept,supplier,category,amount_cents,vat_rate,due_date,status,paid_on,ledger_entry_id'

/** Keyset pagination avoids the API row limit and keeps the calendar complete. */
async function loadRows(
  db: SupabaseClient,
  table:
    | 'invoices'
    | 'scheduled_payments'
    | 'ledger_entries'
    | 'supplier_invoices'
    | 'supplier_due_balances'
    | 'supplier_payments'
    | 'active_supplier_balance_movements'
    | 'invoice_payment_operations'
    | 'invoice_payment_refunds',
  tenantId: string,
  columns: string,
  dueRange?: { from: string; to: string },
) {
  const rows: Record<string, unknown>[] = []
  let cursor = ''
  for (;;) {
    let query = db.from(table).select(columns).eq('tenant_id', tenantId).order('id').limit(500)
    if (table === 'ledger_entries') query = query.eq('kind', 'expense').not('paid_on', 'is', null)
    if (table === 'supplier_invoices') query = query.eq('status', 'registered')
    if (table === 'supplier_due_balances') query = query.gt('pending_cents', 0)
    if (table === 'active_supplier_balance_movements')
      query = query.in('kind', ['advance', 'refund'])
    if (dueRange)
      query = query
        .gte('due_date', dueRange.from)
        .lte('due_date', dueRange.to)
        .neq('status', 'cancelled')
    if (cursor) query = query.gt('id', cursor)
    const { data, error } = await query
    if (error) throw new Error(error.message)
    const page = (data ?? []) as unknown as Record<string, unknown>[]
    rows.push(...page)
    if (page.length < 500) return rows
    const next = page.at(-1)?.id
    if (typeof next !== 'string') throw new Error('No se pudo completar la lectura del calendario')
    if (!next || next === cursor) throw new Error('No se pudo completar la lectura del calendario')
    cursor = next
  }
}

export async function loadPaymentCalendar(tenantId: string, db = createBrowserSupabaseClient()) {
  const [
    invoices,
    payments,
    expenses,
    suppliers,
    dues,
    settlements,
    supplierCash,
    receipts,
    refunds,
  ] = await Promise.all([
    loadRows(
      db,
      'invoices',
      tenantId,
      'id,number,concept,due_date,total_cents,paid_cents,document_snapshot',
    ),
    loadRows(db, 'scheduled_payments', tenantId, scheduledPaymentColumns),
    loadRows(db, 'ledger_entries', tenantId, 'id,concept,counterparty_name,paid_on,amount_cents'),
    loadRows(db, 'supplier_invoices', tenantId, 'id,number,supplier_name,ledger_entry_id'),
    loadRows(db, 'supplier_due_balances', tenantId, 'id,invoice_id,due_date,pending_cents'),
    loadRows(
      db,
      'supplier_payments',
      tenantId,
      'id,paid_on,amount_cents,suppliers(name),supplier_payment_reversals(id)',
    ),
    loadRows(
      db,
      'active_supplier_balance_movements',
      tenantId,
      'id,kind,effective_on,amount_cents',
    ),
    loadRows(db, 'invoice_payment_operations', tenantId, 'id,invoice_id,payment_date,amount_cents'),
    loadRows(db, 'invoice_payment_refunds', tenantId, 'id,invoice_id,refund_date,amount_cents'),
  ])
  return {
    invoices: invoices as CalendarInvoice[],
    payments: payments as ScheduledPayment[],
    movements: {
      expenses,
      suppliers,
      dues,
      settlements,
      supplierCash,
      receipts,
      refunds,
    } as CalendarMovements,
  }
}

/** Only scheduled payments whose due date is visible; RLS restricts reads to the tenant's admins. */
export async function loadScheduledPaymentsForPeriod(
  tenantId: string,
  from: string,
  to: string,
  db = createBrowserSupabaseClient(),
) {
  const civilDate = /^\d{4}-\d{2}-\d{2}$/
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000
  if (
    !civilDate.test(from) ||
    !civilDate.test(to) ||
    !Number.isInteger(days) ||
    days < 0 ||
    days > 41
  )
    throw new Error('Selecciona un periodo de calendario válido.')
  return (await loadRows(db, 'scheduled_payments', tenantId, scheduledPaymentColumns, {
    from,
    to,
  })) as ScheduledPayment[]
}

export async function saveScheduledPayment(payment: ScheduledPayment) {
  const { error } = await createBrowserSupabaseClient().rpc('save_scheduled_payment', {
    p_id: payment.id,
    p_tenant_id: payment.tenant_id,
    p_concept: payment.concept,
    p_supplier: payment.supplier,
    p_category: payment.category,
    p_amount_cents: payment.amount_cents,
    p_vat_rate: payment.vat_rate,
    p_due_date: payment.due_date,
  })
  if (error) throw new Error(error.message)
}

export async function settleScheduledPayment(tenantId: string, id: string, date: string) {
  const { error } = await createBrowserSupabaseClient().rpc('settle_scheduled_payment', {
    p_tenant_id: tenantId,
    p_id: id,
    p_paid_on: date,
  })
  if (error) throw new Error(error.message)
}

export async function cancelScheduledPayment(tenantId: string, id: string) {
  const { error } = await createBrowserSupabaseClient().rpc('cancel_scheduled_payment', {
    p_tenant_id: tenantId,
    p_id: id,
  })
  if (error) throw new Error(error.message)
}
