import { zip } from 'fflate'

import { centsToPlain } from '@/shared/domain/money'
import { writeCsv } from '@/shared/lib/write-csv'
import { invoiceFromRow } from '@/shared/store/supabase-mappers'

import {
  archiveSupplierExport,
  downloadSupplierOriginal,
  loadSupplierExport,
} from '../infrastructure/supplier-invoice-repository'

const encoder = new TextEncoder()
function csv(columns: string[], rows: (string | number | null | undefined)[][]) {
  return encoder.encode(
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
const stringValue = (value: unknown) => (typeof value === 'string' ? value : '')
const money = (value: number | null | undefined) => centsToPlain(value ?? 0)

export async function exportSupplierInvoices(
  tenantId: string,
  month: string,
  batchId: string,
  endMonth = month,
) {
  if (
    ![month, endMonth].every(
      (value) => /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && value >= '1900-01' && value < '9999-12',
    ) ||
    endMonth < month
  )
    throw new Error('Selecciona el periodo.')
  const end = new Date(Date.UTC(Number(endMonth.slice(0, 4)), Number(endMonth.slice(5)), 1))
    .toISOString()
    .slice(0, 10)
  const data = await loadSupplierExport(tenantId, batchId, month + '-01', end)
  const files: Record<string, Uint8Array> = {}
  let totalBytes = 0
  async function addFile(name: string, blob: Blob) {
    totalBytes += blob.size
    if (totalBytes > 23 * 1024 * 1024)
      throw new Error('Los documentos superan el límite del lote. Selecciona un periodo más corto.')
    files[name] = new Uint8Array(await blob.arrayBuffer())
  }
  const exported = new Map<string, string>()
  for (const invoice of data.invoices) {
    if (!invoice.original_path) continue
    const extension = /\.(pdf|jpg|png|webp)$/.exec(invoice.original_path)?.[1]
    if (!extension) throw new Error('Un original tiene un formato inesperado.')
    const name = 'facturas-recibidas/' + invoice.id + '.' + extension
    await addFile(name, await downloadSupplierOriginal(invoice.original_path))
    exported.set(invoice.id, name)
  }
  for (const doc of data.documents) {
    if (doc.role === 'original') continue
    const extension = /\.(pdf|jpg|png|webp)$/.exec(doc.storage_path)?.[1]
    if (!extension) throw new Error('Un adjunto tiene un formato inesperado.')
    await addFile(
      'facturas-recibidas/' + doc.invoice_id + '/' + doc.id + '.' + extension,
      await downloadSupplierOriginal(doc.storage_path),
    )
  }
  const issued = data.issued.map(invoiceFromRow)
  if (issued.length > 250)
    throw new Error('El lote supera 250 facturas emitidas. Selecciona un periodo más corto.')
  if (issued.length) {
    const { issuedInvoicePdf } = await import('../infrastructure/issued-invoice-export-pdf')
    for (const invoice of issued)
      await addFile(
        'facturas-emitidas/' + invoice.id + '.pdf',
        await issuedInvoicePdf(invoice, data.issuer, data.cutoff),
      )
  }
  files['facturas-recibidas.csv'] = csv(
    [
      'id',
      'recepcion',
      'numero',
      'tipo',
      'proveedor',
      'pais',
      'nif',
      'emision',
      'operacion',
      'recepcion_fecha',
      'registro',
      'periodo_fiscal',
      'concepto',
      'categoria',
      'moneda',
      'total_documento',
      'ajuste_exigible',
      'liquidado',
      'pendiente',
      'rectifica',
      'original',
      'id_apunte',
    ],
    data.invoices.map((i) => [
      i.id,
      i.reception_number,
      i.number,
      i.document_type,
      i.supplier_name,
      i.tax_country,
      i.tax_id,
      i.issue_date,
      stringValue(i.details?.operationDate),
      stringValue(i.details?.receivedDate),
      i.accounting_date,
      stringValue(i.details?.taxPeriod),
      i.concept,
      stringValue(i.details?.category),
      'EUR',
      money(i.fiscal?.document.payableCents ?? i.total_cents),
      money(i.total_cents),
      money(Math.max(0, i.total_cents ?? 0) - i.pending),
      money(i.pending),
      data.rectifications
        .filter((r) => r.id === i.id)
        .map((r) => r.number)
        .join(' | '),
      exported.get(i.id),
      i.ledger_entry_id,
    ]),
  )
  files['desglose-impuestos-recibidas.csv'] = csv(
    [
      'id_factura',
      'magnitud',
      'regimen',
      'tipo_iva',
      'base',
      'cuota',
      'deducible',
      'retencion',
      'recargo',
      'motivo',
      'estado_fiscal',
    ],
    data.invoices.flatMap((invoice) => {
      if (!invoice.fiscal)
        return (invoice.vat_breakdown ?? []).map((t) => [
          invoice.id,
          'registro',
          'ordinary',
          t.rate,
          money(t.baseCents),
          money(t.vatCents),
          money(t.vatCents),
          '0.00',
          '0.00',
          '',
          'recorded',
        ])
      const fiscal = invoice.fiscal
      return (
        [
          ['documento', fiscal.documentRows],
          ['ajuste', fiscal.adjustmentRows],
        ] as const
      ).flatMap(([kind, rows]) =>
        rows.map((row) => [
          invoice.id,
          kind,
          row.regime,
          row.rate,
          money(row.baseCents),
          money(row.vatCents),
          money(row.deductibleCents),
          money(row.withholdingCents),
          money(row.surchargeCents),
          row.reason,
          fiscal.taxState,
        ]),
      )
    }),
  )
  files['facturas-emitidas.csv'] = csv(
    [
      'id',
      'numero',
      'emision',
      'vencimiento',
      'cliente',
      'nif',
      'concepto',
      'base',
      'tipo_iva',
      'total',
      'cobrado',
      'pdf',
    ],
    issued.map((invoice) => [
      invoice.id,
      invoice.number,
      invoice.issuedAt,
      invoice.dueDate,
      invoice.snapshot?.client.name,
      invoice.snapshot?.client.taxId,
      invoice.concept,
      money(Math.round(invoice.totalCents / (1 + invoice.vatRate / 100))),
      invoice.vatRate,
      money(invoice.totalCents),
      money(invoice.paidCents),
      'facturas-emitidas/' + invoice.id + '.pdf',
    ]),
  )
  files['otros-gastos.csv'] = csv(
    ['id', 'fecha', 'concepto', 'total', 'categoria', 'documento', 'proveedor', 'nif'],
    data.expenses.map((e) => [
      e.id,
      e.date,
      e.concept,
      money(e.total),
      e.category,
      e.number,
      e.name,
      e.tax_id,
    ]),
  )
  files['pagos-proveedores.csv'] = csv(
    [
      'id',
      'proveedor_id',
      'tipo',
      'fecha',
      'importe',
      'metodo',
      'referencia',
      'origen_anticipo',
      'origen_abono',
      'vencimiento',
      'reversion_de',
      'revertido_el',
    ],
    [
      ...data.payments.map((p) => [
        p.id,
        p.supplier_id,
        'pago',
        p.paid_on,
        money(p.amount_cents),
        p.method,
        p.reversal?.reason,
        '',
        '',
        '',
        '',
        p.reversal?.created_at,
      ]),
      ...data.movements.map((m) => [
        m.id,
        m.supplier_id,
        m.kind,
        m.effective_on,
        money(m.amount_cents),
        m.method,
        m.reference,
        m.advance_id,
        m.credit_id,
        m.due_id,
        m.reversal_of,
        '',
      ]),
    ],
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
      money(a.amount),
      a.date,
      a.method,
      a.reversed_at,
      a.reason,
    ]),
  )
  const tax = data.taxPeriod.reduce(
    (acc, row) => {
      if (row.fiscal) {
        acc.supported += row.fiscal.supportedCents
        acc.withholding += row.fiscal.withholdingCents
        acc.surcharge += row.fiscal.surchargeCents
        if (row.fiscal.taxState === 'recorded') {
          acc.selfAssessed += row.fiscal.selfAssessedCents
          acc.deductible += row.fiscal.deductibleCents
        } else acc.review++
      } else
        for (const line of row.taxes ?? []) {
          acc.supported += line.vatCents
          acc.deductible += line.vatCents
        }
      return acc
    },
    { supported: 0, withholding: 0, surcharge: 0, selfAssessed: 0, deductible: 0, review: 0 },
  )
  const otherVat = data.otherTax.reduce((sum, taxRow) => {
    if (taxRow.vat) return sum + taxRow.vat.reduce((total, row) => total + row.vatCents, 0)
    const gross = data.expenses.find((item) => item.id === taxRow.id)?.total ?? 0
    return sum + gross - Math.round(gross / (1 + taxRow.rate / 100))
  }, 0)
  const salesVat = issued.reduce(
    (sum, invoice) =>
      sum + invoice.totalCents - Math.round(invoice.totalCents / (1 + invoice.vatRate / 100)),
    0,
  )
  files['resumen-impuestos.csv'] = csv(
    ['magnitud', 'valor'],
    [
      ['IVA soportado en recibidas', money(tax.supported)],
      ['IVA deducible registrado en recibidas', money(tax.deductible)],
      ['IVA de otros gastos', money(otherVat)],
      ['IVA devengado en emitidas', money(salesVat)],
      ['IVA autorrepercutido registrado', money(tax.selfAssessed)],
      ['Retenciones', money(tax.withholding)],
      ['Recargos', money(tax.surcharge)],
      ['Documentos pendientes de revisión', tax.review],
    ],
  )
  files['manifest.json'] = encoder.encode(
    JSON.stringify(
      {
        version: 2,
        batchId,
        start: month,
        endBefore: end,
        cutoff: data.cutoff,
        received: data.invoices.length,
        issued: issued.length,
        issuedPdf: 'Copias generadas a partir del registro de emisión',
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
  const blob = await archiveSupplierExport(tenantId, batchId, bytes)
  downloadInvoiceFile(
    blob,
    'contabilidad-' + month + (endMonth === month ? '' : '-' + endMonth) + '.zip',
  )
}
