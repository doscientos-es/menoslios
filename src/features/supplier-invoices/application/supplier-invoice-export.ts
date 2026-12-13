import { zip } from 'fflate'

import { centsToPlain } from '@/shared/domain/money'
import { writeCsv } from '@/shared/lib/write-csv'

import {
  downloadSupplierOriginal,
  loadSupplierExport,
} from '../infrastructure/supplier-invoice-repository'

function csv(columns: string[], rows: (string | number | null)[][]) {
  return new TextEncoder().encode(
    writeCsv(
      columns,
      rows.map((row) => row.map((value) => String(value ?? ''))),
    ),
  )
}

export function downloadInvoiceFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.download = name
  link.href = url
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function exportSupplierInvoices(tenantId: string, month: string) {
  const data = await loadSupplierExport(tenantId, month)
  const files: Record<string, Uint8Array> = {}
  const originalNames = new Map<string, string>()
  let documentBytes = 0
  for (const invoice of data.invoices) {
    if (!invoice.original_path) continue
    const extension = /\.(pdf|jpg|png|webp)$/.exec(invoice.original_path)?.[1]
    if (!extension) throw new Error('Un original tiene un formato inesperado.')
    const name = 'facturas-recibidas/' + invoice.id + '.' + extension
    const blob = await downloadSupplierOriginal(invoice.original_path)
    documentBytes += blob.size
    if (documentBytes > 96 * 1024 * 1024)
      throw new Error('Los originales superan el límite de 96 MB por exportación.')
    files[name] = new Uint8Array(await blob.arrayBuffer())
    originalNames.set(invoice.id, name)
  }
  files['facturas-recibidas.csv'] = csv(
    [
      'id',
      'numero',
      'proveedor',
      'nif',
      'emision',
      'registro',
      'concepto',
      'moneda',
      'total',
      'pagado',
      'pendiente',
      'original',
      'id_apunte',
    ],
    data.invoices.map((i) => [
      i.id,
      i.number,
      i.supplier_name,
      i.tax_id,
      i.issue_date,
      i.accounting_date,
      i.concept,
      'EUR',
      (i.total_cents ?? 0) / 100,
      ((i.total_cents ?? 0) - i.pending) / 100,
      i.pending / 100,
      originalNames.get(i.id) ?? '',
      i.ledger_entry_id,
    ]),
  )
  files['desglose-impuestos-recibidas.csv'] = csv(
    ['id_factura', 'tipo_iva', 'base', 'cuota', 'deducible'],
    data.invoices.flatMap((i) =>
      (i.vat_breakdown ?? []).map((t) => [
        i.id,
        t.rate,
        centsToPlain(t.baseCents),
        centsToPlain(t.vatCents),
        centsToPlain(t.vatCents),
      ]),
    ),
  )
  files['otros-gastos.csv'] = csv(
    ['id', 'fecha', 'concepto', 'total', 'categoria', 'documento', 'proveedor', 'nif'],
    data.expenses.map((e) => [
      e.id,
      e.date,
      e.concept,
      e.total / 100,
      e.category,
      e.number,
      e.name,
      e.tax_id,
    ]),
  )
  files['aplicaciones-pagos-proveedores.csv'] = csv(
    [
      'id_factura',
      'id_vencimiento',
      'id_pago',
      'importe_aplicado',
      'fecha_pago',
      'metodo',
      'revertido_el',
      'motivo',
    ],
    data.applications.map((a) => [
      a.invoice_id,
      a.due_id,
      a.payment_id,
      a.amount / 100,
      a.date,
      a.method,
      a.reversed_at,
      a.reason,
    ]),
  )
  files['manifest.json'] = new TextEncoder().encode(
    JSON.stringify(
      {
        version: 1,
        month,
        cutoff: data.cutoff,
        invoices: data.invoices.length,
        files: Object.keys(files),
      },
      null,
      2,
    ),
  )
  const bytes = await new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    zip(files, { level: 0 }, (error, output) =>
      error ? reject(error) : resolve(Uint8Array.from(output)),
    )
  })
  downloadInvoiceFile(
    new Blob([bytes], { type: 'application/zip' }),
    'facturas-recibidas-' + month + '.zip',
  )
}
