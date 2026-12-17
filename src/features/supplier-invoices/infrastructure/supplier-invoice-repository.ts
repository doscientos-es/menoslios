import { z } from 'zod'

import { ledgerVatBreakdownSchema } from '@/shared/domain/ledger-vat'
import { supplierInvoiceFiscalSchema } from '@/shared/domain/supplier-tax'
import { receiptUpload, uploadExtension } from '@/shared/domain/upload-file'
import { todayInMadrid } from '@/shared/lib/date-range'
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
import { invoiceOcrResult } from '../domain/supplier-ocr'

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
  fiscal: supplierInvoiceFiscalSchema.nullish(),
  details: z.record(z.unknown()).nullish(),
  tax_country: z.string().optional(),
  document_type: z.enum(['ordinary', 'simplified', 'difference', 'replacement']).optional(),
  reception_number: z.number().nullish(),
  created_at: z.string(),
})
const listRow = invoiceRow.extend({
  pending_cents: z.number().nullable(),
  next_due_date: z.string().nullable(),
  credit_cents: z.number().nullish(),
  project_id: z.string().nullish(),
  export_state: z.enum(['new', 'changed', 'exported']).optional(),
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
  supplierId = '',
  state = 'all',
  projectId = '',
  exportState = 'all',
) {
  let query = createBrowserSupabaseClient()
    .from('supplier_invoice_list')
    .select('*', { count: 'exact' })
    .eq('tenant_id', tenantId)
    .neq('status', 'discarded')
  if (supplierId) query = query.eq('supplier_id', supplierId)
  if (projectId) query = query.eq('project_id', projectId)
  if (exportState !== 'all') query = query.eq('export_state', exportState)
  if (state === 'draft') query = query.eq('status', 'draft')
  if (state === 'pending') query = query.gt('pending_cents', 0)
  if (state === 'overdue') query = query.gt('pending_cents', 0).lt('next_due_date', todayInMadrid())
  if (state === 'paid') query = query.eq('pending_cents', 0).gt('total_cents', 0)
  if (state === 'credit') query = query.lt('total_cents', 0)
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
  const { error } = await createBrowserSupabaseClient().rpc('register_supplier_fiscal_invoice', {
    p_tenant: tenantId,
    p_id: id,
    p_version: version,
    p_payload: invoice,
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

const accountingSnapshot = exportSnapshot.extend({
  issuer: z.object({ name: z.string(), taxId: z.string(), address: z.string().nullable() }),
  issued: z.record(z.unknown()).array(),
  documents: z
    .object({ id: z.string(), invoice_id: z.string(), storage_path: z.string(), role: z.string() })
    .array(),
  rectifications: z.object({ id: z.string(), original: z.string(), number: z.string() }).array(),
  movements: z
    .object({
      id: z.string(),
      supplier_id: z.string(),
      kind: z.string(),
      effective_on: z.string(),
      amount_cents: z.number(),
      method: z.string().nullable(),
      reference: z.string(),
      advance_id: z.string().nullable(),
      credit_id: z.string().nullable(),
      due_id: z.string().nullable(),
      reversal_of: z.string().nullable(),
    })
    .array(),
  payments: z
    .object({
      id: z.string(),
      supplier_id: z.string(),
      paid_on: z.string(),
      amount_cents: z.number(),
      method: z.string(),
      reversal: z.object({ created_at: z.string(), reason: z.string() }).nullable(),
    })
    .array(),
  otherTax: z
    .object({ id: z.string(), rate: z.number(), vat: ledgerVatBreakdownSchema.nullable() })
    .array(),
  taxPeriod: z
    .object({
      id: z.string(),
      fiscal: supplierInvoiceFiscalSchema.nullable(),
      taxes: ledgerVatBreakdownSchema.nullable(),
    })
    .array(),
})

const exportBucket = 'supplier-accounting-exports'
export async function loadSupplierExport(
  tenantId: string,
  batchId: string,
  start: string,
  end: string,
) {
  const { data, error } = await createBrowserSupabaseClient().rpc(
    'prepare_supplier_accounting_export',
    {
      p_tenant: tenantId,
      p_batch: batchId,
      p_start: start,
      p_end: end,
    },
  )
  if (error) throw new Error(error.message)
  return accountingSnapshot.parse(data)
}

export async function archiveSupplierExport(
  tenantId: string,
  batchId: string,
  bytes: Uint8Array<ArrayBuffer>,
) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
  const storage = browserFileStorage(exportBucket)
  const path = tenantId + '/' + batchId + '/' + hash + '.zip'
  const blob = new Blob([bytes], { type: 'application/zip' })
  if (blob.size > 24 * 1024 * 1024)
    throw new Error('El lote supera 24 MB. Selecciona un periodo más corto.')
  try {
    await uploadStorageFile(storage, { path, body: blob, contentType: 'application/zip' })
  } catch (error) {
    try {
      await signedStorageUrl(storage, path, 60)
    } catch {
      throw error
    }
  }
  const { error } = await createBrowserSupabaseClient().rpc('finish_supplier_accounting_export', {
    p_tenant: tenantId,
    p_batch: batchId,
    p_hash: hash,
  })
  if (error) throw new Error(error.message)
  return blob
}

export async function listSupplierExports(tenantId: string, page: number) {
  const { data, error, count } = await createBrowserSupabaseClient()
    .from('supplier_accounting_exports')
    .select('id,start_on,end_before,created_at,ready_at,storage_path,sha256', { count: 'exact' })
    .eq('tenant_id', tenantId)
    .not('ready_at', 'is', null)
    .order('created_at', { ascending: false })
    .order('id')
    .range(page * 20, (page + 1) * 20 - 1)
  if (error) throw new Error(error.message)
  return {
    items: z
      .object({
        id: z.string(),
        start_on: z.string(),
        end_before: z.string(),
        created_at: z.string(),
        ready_at: z.string(),
        storage_path: z.string(),
        sha256: z.string(),
      })
      .array()
      .parse(data),
    more: (count ?? 0) > (page + 1) * 20,
  }
}
export const downloadSupplierExport = (path: string) =>
  downloadStorageBlob(browserFileStorage(exportBucket), path)

const profileRow = z.object({
  supplier_id: z.string(),
  legal_name: z.string(),
  tax_id: z.string().nullable(),
  tax_country: z.string(),
  billing_address: z.string(),
  payment_days: z.number(),
  payment_method: z.string(),
  expense_category: z.string(),
  iban: z.string().nullable(),
  accounting_code: z.string(),
  notes: z.string(),
  archived_at: z.string().nullable(),
  updated_at: z.string(),
})
export type SupplierFiscalProfile = z.infer<typeof profileRow>

export async function listSupplierProfiles(tenantId: string) {
  const { data, error } = await createBrowserSupabaseClient()
    .from('supplier_invoice_profiles')
    .select('*')
    .eq('tenant_id', tenantId)
    .order('supplier_id')
  if (error) throw new Error(error.message)
  return profileRow.array().parse(data)
}

export async function saveSupplierProfile(
  tenantId: string,
  supplierId: string,
  expected: string | null,
  input: Record<string, unknown>,
) {
  const { error } = await createBrowserSupabaseClient().rpc('save_supplier_invoice_profile', {
    p_tenant: tenantId,
    p_supplier: supplierId,
    p_expected: expected,
    p_data: input,
  })
  if (error) throw new Error(error.message)
}

export async function listRectificationOriginals(
  tenantId: string,
  supplierId: string,
  query: string,
) {
  const request = createBrowserSupabaseClient()
    .from('supplier_invoices')
    .select('id,number,issue_date')
    .eq('tenant_id', tenantId)
    .eq('supplier_id', supplierId)
    .eq('status', 'registered')
    .in('document_type', ['ordinary', 'simplified'])
    .order('issue_date', { ascending: false })
    .limit(75)
  const { data, error } = await (query.trim()
    ? request.ilike('number', '%' + query.trim().replace(/[\\%_]/g, '\\$&') + '%')
    : request)
  if (error) throw new Error(error.message)
  return z
    .object({ id: z.string(), number: z.string(), issue_date: z.string() })
    .array()
    .parse(data)
}

export async function loadSupplierOcr(tenantId: string, invoiceId: string) {
  const { data, error } = await createBrowserSupabaseClient()
    .from('supplier_invoice_ocr_jobs')
    .select(
      'id,document_id,status,attempt_count,last_error,result,supplier_invoice_documents(storage_path)',
    )
    .eq('tenant_id', tenantId)
    .eq('invoice_id', invoiceId)
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return z
    .object({
      id: z.string(),
      document_id: z.string(),
      status: z.enum(['queued', 'processing', 'succeeded', 'failed']),
      attempt_count: z.number(),
      last_error: z.string().nullable(),
      result: invoiceOcrResult.nullable(),
      supplier_invoice_documents: z.object({ storage_path: z.string() }).nullable(),
    })
    .array()
    .parse(data)
}

export async function enqueueSupplierInvoiceOcr(
  tenantId: string,
  invoiceId: string,
  original: InvoiceOriginal,
  retry: boolean,
) {
  const { error } = await createBrowserSupabaseClient().rpc('enqueue_supplier_invoice_ocr', {
    p_tenant: tenantId,
    p_invoice: invoiceId,
    p_document: original,
    p_retry: retry,
  })
  if (error) throw new Error(error.message)
}

export async function listSupplierDocuments(tenantId: string, invoiceId: string) {
  const { data, error } = await createBrowserSupabaseClient()
    .from('supplier_invoice_documents')
    .select('id,storage_path,name,sha256,role,created_at')
    .eq('tenant_id', tenantId)
    .eq('invoice_id', invoiceId)
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return z
    .object({
      id: z.string(),
      storage_path: z.string(),
      name: z.string(),
      sha256: z.string(),
      role: z.string(),
      created_at: z.string(),
    })
    .array()
    .parse(data)
}

export async function addSupplierDocument(
  tenantId: string,
  invoiceId: string,
  document: InvoiceOriginal,
  role: string,
  paymentId?: string,
) {
  const { error } = await createBrowserSupabaseClient().rpc('save_supplier_invoice_document', {
    p_tenant: tenantId,
    p_invoice: invoiceId,
    p_document: { ...document, paymentId },
    p_role: role,
  })
  if (error) throw new Error(error.message)
}

export const supplierPreviewUrl = (path: string) =>
  signedStorageUrl(browserFileStorage(bucket), path, 120)

export async function listSupplierCredits(tenantId: string, supplierId: string) {
  const { data, error } = await createBrowserSupabaseClient()
    .from('supplier_credits_available')
    .select('*')
    .eq('tenant_id', tenantId)
    .eq('supplier_id', supplierId)
    .gt('available_cents', 0)
    .order('source_date')
    .limit(200)
  if (error) throw new Error(error.message)
  return z
    .object({
      id: z.string(),
      source: z.enum(['advance', 'credit']),
      source_date: z.string(),
      label: z.string(),
      available_cents: z.number(),
    })
    .array()
    .parse(data)
}

export async function listSupplierMovements(tenantId: string, supplierId: string, page: number) {
  const { data, error, count } = await createBrowserSupabaseClient()
    .from('supplier_balance_movements')
    .select('*', { count: 'exact' })
    .eq('tenant_id', tenantId)
    .eq('supplier_id', supplierId)
    .order('created_at', { ascending: false })
    .order('id')
    .range(page * 20, (page + 1) * 20 - 1)
  if (error) throw new Error(error.message)
  return {
    items: z
      .object({
        id: z.string(),
        kind: z.enum(['advance', 'apply_advance', 'compensate', 'refund', 'reverse']),
        effective_on: z.string(),
        amount_cents: z.number(),
        reference: z.string(),
        reversal_of: z.string().nullable(),
        reversed: z.object({ id: z.string() }).nullable().optional(),
      })
      .array()
      .parse(data),
    more: (count ?? 0) > (page + 1) * 20,
  }
}

export async function moveSupplierBalance(
  tenantId: string,
  supplierId: string,
  id: string,
  input: Record<string, unknown>,
) {
  const { error } = await createBrowserSupabaseClient().rpc('record_supplier_balance_movement', {
    p_tenant: tenantId,
    p_supplier: supplierId,
    p_id: id,
    p_input: input,
  })
  if (error) throw new Error(error.message)
}

export async function receiveSupplierStock(
  tenantId: string,
  invoiceId: string,
  positions: number[],
) {
  const { error } = await createBrowserSupabaseClient().rpc('receive_supplier_invoice_stock', {
    p_tenant: tenantId,
    p_invoice: invoiceId,
    p_positions: positions,
  })
  if (error) throw new Error(error.message)
}

export async function listSupplierAlerts(tenantId: string) {
  const db = createBrowserSupabaseClient()
  const [preferences, alerts] = await Promise.all([
    db.from('supplier_due_preferences').select('days').eq('tenant_id', tenantId).maybeSingle(),
    db.rpc('list_supplier_due_alerts', { p_tenant: tenantId }),
  ])
  if (preferences.error || alerts.error)
    throw new Error(preferences.error?.message ?? alerts.error?.message)
  return {
    days: z.number().parse(preferences.data?.days ?? 0),
    items: z
      .object({
        invoice_id: z.string(),
        number: z.string(),
        supplier: z.string(),
        due_date: z.string(),
        pending_cents: z.number(),
      })
      .array()
      .parse(alerts.data),
  }
}
export async function saveSupplierAlertDays(tenantId: string, days: number) {
  const { error } = await createBrowserSupabaseClient().rpc('save_supplier_due_preferences', {
    p_tenant: tenantId,
    p_days: days,
  })
  if (error) throw new Error(error.message)
}

export async function getSupplierInvoice(tenantId: string, id: string) {
  const { data, error } = await createBrowserSupabaseClient()
    .from('supplier_invoice_list')
    .select('*')
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .single()
  if (error) throw new Error(error.message)
  return listRow.parse(data)
}

export async function consumeSupplierStock(
  tenantId: string,
  invoiceId: string,
  line: number,
  quantity: number,
  target: { id: string; kind: 'work' | 'contract' },
  date: string,
  operation: string,
) {
  const { error } = await createBrowserSupabaseClient().rpc('consume_supplier_invoice_stock', {
    p_tenant: tenantId,
    p_invoice: invoiceId,
    p_line: line,
    p_quantity: quantity,
    p_work: target.kind === 'work' ? target.id : null,
    p_contract: target.kind === 'contract' ? target.id : null,
    p_date: date,
    p_operation: operation,
  })
  if (error) throw new Error(error.message)
}

export async function supplierFiscalIndicators(tenantId: string, period: string) {
  const { data, error } = await createBrowserSupabaseClient().rpc('supplier_invoice_indicators', {
    p_tenant: tenantId,
    p_period: period,
  })
  if (error) throw new Error(error.message)
  return z.object({ deductible: z.number(), review: z.number() }).parse(data)
}
