import { z } from 'zod'

import { ledgerVatBreakdownSchema } from '@/shared/domain/ledger-vat'
import { receiptUpload, uploadExtension } from '@/shared/domain/upload-file'
import {
  browserFileStorage,
  downloadStorageBlob,
  signedStorageUrl,
  uploadStorageFile,
} from '@/shared/lib/supabase/browser-file-storage'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

import {
  type InvoiceDraft,
  type InvoiceOriginal,
  type registrationFromDraft,
} from '../domain/supplier-invoice'

const bucket = 'supplier-invoice-originals'
const pageSize = 25
const invoiceRow = z.object({
  id: z.string().uuid(),
  version: z.number(),
  status: z.enum(['draft', 'registered', 'discarded']),
  draft: z.record(z.unknown()),
  supplier_id: z.string().uuid().nullable(),
  supplier_name: z.string().nullable(),
  tax_id: z.string().nullable(),
  number: z.string().nullable(),
  issue_date: z.string().nullable(),
  accounting_date: z.string().nullable(),
  concept: z.string().nullable(),
  total_cents: z.number().nullable(),
  ledger_entry_id: z.string().uuid().nullable(),
  original_path: z.string().nullable(),
  original_name: z.string().nullable(),
  vat_breakdown: ledgerVatBreakdownSchema.nullable(),
  created_at: z.string(),
})
const listRow = invoiceRow.extend({
  pending_cents: z.number().nullable(),
  next_due_date: z.string().nullable(),
})
export type SupplierInvoiceListItem = z.infer<typeof listRow>
const dueRow = z.object({
  id: z.string().uuid(),
  invoice_id: z.string().uuid(),
  due_date: z.string(),
  amount_cents: z.number(),
  pending_cents: z.number(),
})
const paymentRow = z.object({
  id: z.string().uuid(),
  amount_cents: z.number(),
  paid_on: z.string(),
  method: z.string(),
  applications: z.record(z.number()),
  supplier_payment_reversals: z.object({ reason: z.string() }).nullable(),
})
export type SupplierInvoice = z.infer<typeof invoiceRow>
export type SupplierDue = z.infer<typeof dueRow>
export type SupplierPayment = z.infer<typeof paymentRow>

export async function listSupplierInvoices(
  tenantId: string,
  page: number,
  search: string,
  month: string,
) {
  let query = createBrowserSupabaseClient()
    .from('supplier_invoice_list')
    .select('*', { count: 'exact' })
    .eq('tenant_id', tenantId)
    .neq('status', 'discarded')
  if (search) {
    const expression = search.replace(/[\\"%_]/g, (character) => '\\' + character)
    query = query.or(
      ['number', 'supplier_name', 'tax_id', 'concept']
        .map((column) => column + '.ilike."%' + expression + '%"')
        .join(','),
    )
  }
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month >= '1900-01' && month < '9999-12') {
    const nextMonth = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 1))
    query = query
      .gte('accounting_date', month + '-01')
      .lt('accounting_date', nextMonth.toISOString().slice(0, 10))
  }
  const { data, error, count } = await query
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(page * pageSize, (page + 1) * pageSize - 1)
  if (error) throw new Error(error.message)
  return { invoices: listRow.array().parse(data), hasMore: (count ?? 0) > (page + 1) * pageSize }
}

export async function supplierDues(tenantId: string, invoiceId: string) {
  const { data, error } = await createBrowserSupabaseClient()
    .from('supplier_due_balances')
    .select('id,invoice_id,due_date,amount_cents,pending_cents')
    .eq('tenant_id', tenantId)
    .eq('invoice_id', invoiceId)
    .order('due_date')
    .order('id')
  if (error) throw new Error(error.message)
  return dueRow.array().parse(data)
}

export async function supplierPaymentOptions(
  tenantId: string,
  supplierId: string,
  invoiceId: string,
) {
  const { data, error } = await createBrowserSupabaseClient().rpc('supplier_payment_options', {
    p_tenant: tenantId,
    p_supplier: supplierId,
    p_invoice: invoiceId,
  })
  if (error) throw new Error(error.message)
  return dueRow.extend({ number: z.string() }).array().parse(data)
}

export async function supplierPaymentHistory(tenantId: string, invoiceId: string, page: number) {
  const { data, error } = await createBrowserSupabaseClient().rpc(
    'supplier_invoice_payment_history',
    {
      p_tenant: tenantId,
      p_invoice: invoiceId,
      p_offset: page * pageSize,
    },
  )
  if (error) throw new Error(error.message)
  const rows = paymentRow.array().parse(data)
  return { rows: rows.slice(0, pageSize), hasMore: rows.length > pageSize }
}

export async function saveSupplierDraft(
  tenantId: string,
  id: string,
  version: number,
  draft: InvoiceDraft,
  discard = false,
) {
  const { data, error } = await createBrowserSupabaseClient().rpc('save_supplier_invoice_draft', {
    p_tenant: tenantId,
    p_id: id,
    p_version: version,
    p_draft: draft,
    p_discard: discard,
  })
  if (error) throw new Error(error.message)
  return z.number().int().positive().parse(data)
}

export async function registerSupplierInvoice(
  tenantId: string,
  id: string,
  version: number,
  invoice: ReturnType<typeof registrationFromDraft>,
) {
  const { error } = await createBrowserSupabaseClient().rpc('register_supplier_invoice', {
    p_tenant: tenantId,
    p_id: id,
    p_version: version,
    p_invoice: invoice,
  })
  if (error) throw new Error(error.message)
}

export async function recordSupplierPayment(
  tenantId: string,
  operation: string,
  supplierId: string,
  date: string,
  method: string,
  applications: Record<string, number>,
) {
  const { error } = await createBrowserSupabaseClient().rpc('record_supplier_payment', {
    p_tenant: tenantId,
    p_operation: operation,
    p_supplier: supplierId,
    p_date: date,
    p_method: method,
    p_applications: applications,
  })
  if (error) throw new Error(error.message)
}

export async function reverseSupplierPayment(
  tenantId: string,
  operation: string,
  paymentId: string,
  reason: string,
) {
  const { error } = await createBrowserSupabaseClient().rpc('reverse_supplier_payment', {
    p_tenant: tenantId,
    p_operation: operation,
    p_payment: paymentId,
    p_reason: reason,
  })
  if (error) throw new Error(error.message)
}

const signatures = {
  pdf: (bytes: Uint8Array) => new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-',
  jpg: (bytes: Uint8Array) => bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255,
  png: (bytes: Uint8Array) =>
    [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value),
  webp: (bytes: Uint8Array) => {
    const text = new TextDecoder().decode(bytes)
    return text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP'
  },
}

export async function uploadSupplierOriginal(
  tenantId: string,
  id: string,
  file: File,
): Promise<InvoiceOriginal> {
  const extension = z
    .enum(['pdf', 'jpg', 'png', 'webp'])
    .parse(uploadExtension(file, { ...receiptUpload, maxMiB: 6 }))
  const bytes = await file.arrayBuffer()
  if (!signatures[extension](new Uint8Array(bytes, 0, Math.min(12, bytes.byteLength))))
    throw new Error('El contenido del archivo no corresponde a su formato.')
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
  const path = tenantId + '/' + id + '/' + hash + '.' + extension
  const files = browserFileStorage(bucket)
  try {
    await uploadStorageFile(files, { path, body: file, contentType: file.type })
  } catch (error) {
    // A previous upload may have succeeded before the response was lost.
    try {
      await signedStorageUrl(files, path, 60)
    } catch {
      throw error
    }
  }
  return { hash, path, name: file.name.slice(0, 240) }
}

export const downloadSupplierOriginal = (path: string) =>
  downloadStorageBlob(browserFileStorage(bucket), path)

export async function supplierDueSummary(tenantId: string, today: string, days: number) {
  const { data, error } = await createBrowserSupabaseClient().rpc('supplier_due_summary', {
    p_tenant: tenantId,
    p_today: today,
    p_days: days,
  })
  if (error) throw new Error(error.message)
  return z.object({ pending: z.number(), overdue: z.number(), upcoming: z.number() }).parse(data)
}

const exportSnapshot = z.object({
  cutoff: z.string(),
  invoices: invoiceRow.omit({ draft: true }).extend({ pending: z.number() }).array(),
  expenses: z
    .object({
      id: z.string(),
      date: z.string(),
      concept: z.string(),
      total: z.number(),
      category: z.string(),
      number: z.string().nullable(),
      name: z.string().nullable(),
      tax_id: z.string().nullable(),
    })
    .array(),
  applications: z
    .object({
      invoice_id: z.string(),
      due_id: z.string(),
      payment_id: z.string(),
      amount: z.number(),
      date: z.string(),
      method: z.string(),
      reversed_at: z.string().nullable(),
      reason: z.string().nullable(),
    })
    .array(),
})

export async function loadSupplierExport(tenantId: string, period: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) || period < '1900-01' || period >= '9999-12')
    throw new Error('Selecciona el mes para la exportación.')
  const end = new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5)), 1))
    .toISOString()
    .slice(0, 10)
  const { data, error } = await createBrowserSupabaseClient().rpc('supplier_invoice_export', {
    p_tenant: tenantId,
    p_start: period + '-01',
    p_end: end,
  })
  if (error) throw new Error(error.message)
  return exportSnapshot.parse(data)
}
