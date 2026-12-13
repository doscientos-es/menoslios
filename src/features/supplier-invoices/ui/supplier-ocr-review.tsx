import { Button } from '@doscientos/ui'

import { centsToInput } from '@/shared/domain/money'

import { blankLine, blankTax, normalizeTaxId, type InvoiceDraft } from '../domain/supplier-invoice'
import type { InvoiceOcrResult } from '../domain/supplier-ocr'

export function SupplierOcrReview({
  result,
  draft,
  recipientTaxId,
  apply,
}: {
  result: InvoiceOcrResult
  draft: InvoiceDraft
  recipientTaxId: string
  apply: (draft: InvoiceDraft) => void
}) {
  const values = new Map(result.fields.map((field) => [field.key, field.value]))
  const recipient = values.get('recipientTaxId')
  const mismatch =
    !!recipient &&
    !!recipientTaxId &&
    normalizeTaxId('ES', recipient) !== normalizeTaxId('ES', recipientTaxId)
  const wrongCurrency = Boolean(values.get('currency') && values.get('currency') !== 'EUR')
  return (
    <div className="space-y-3 rounded-md border p-3">
      <p className="text-sm">Revisa los datos con el original antes de incorporarlos.</p>
      {result.multipleDocuments ? (
        <p role="alert" className="text-sm">
          Se han detectado varias facturas. Separa el PDF antes de registrar.
        </p>
      ) : null}
      {mismatch ? (
        <p role="alert" className="text-sm">
          El NIF del destinatario difiere del NIF de tu empresa.
        </p>
      ) : null}
      {wrongCurrency ? (
        <p role="alert" className="text-sm">
          La moneda detectada no es EUR.
        </p>
      ) : null}
      <details>
        <summary className="cursor-pointer text-sm">Ver lectura y páginas</summary>
        <dl className="grid gap-2 pt-2 text-sm sm:grid-cols-2">
          {result.fields.map((field, index) => (
            <div key={field.key + index}>
              <dt className="text-muted-foreground">{ocrLabels[field.key]}</dt>
              <dd className="break-words">
                {field.value || 'Sin identificar'}
                {field.page ? ' · pág. ' + field.page : ''}
                {field.confidence === null
                  ? ''
                  : ' · confianza estimada ' + Math.round(field.confidence * 100) + ' %'}
              </dd>
            </div>
          ))}
        </dl>
      </details>
      <Button
        type="button"
        size="sm"
        variant="outline"
        isDisabled={result.multipleDocuments || wrongCurrency || mismatch}
        onPress={() =>
          apply({
            ...draft,
            source: 'ocr',
            confirmed: false,
            taxId: values.get('issuerTaxId') || draft.taxId,
            taxCountry: values.get('issuerCountry') || draft.taxCountry,
            number: values.get('number') || draft.number,
            concept: values.get('concept') || draft.concept,
            issueDate: values.get('issueDate') || draft.issueDate,
            operationDate: values.get('operationDate') || draft.operationDate,
            total: values.get('total') || draft.total,
            taxes: result.taxes.length
              ? result.taxes.map((tax) => ({
                  ...blankTax,
                  rate: tax.rate?.toString() ?? '',
                  base: asInput(tax.baseCents),
                  vat: asInput(tax.vatCents),
                  surcharge: asInput(tax.surchargeCents),
                  withholding: asInput(tax.withholdingCents),
                  deduction: '',
                }))
              : draft.taxes,
            terms: result.terms.length
              ? result.terms.map((term) => ({
                  date: term.date ?? '',
                  amount: asInput(term.amountCents),
                }))
              : draft.terms,
            lines: result.lines.length
              ? result.lines.map((line) => ({
                  ...blankLine,
                  description: line.description,
                  reference: line.reference ?? '',
                  unit: line.unit ?? '',
                  quantity: line.quantity?.toString() ?? '',
                  unitPrice: line.unitCents === null ? '' : String(line.unitCents / 100),
                  discount: line.discountPercent?.toString() ?? '0',
                  rate: line.rate?.toString() ?? '',
                  vat: asInput(line.vatCents),
                }))
              : draft.lines,
          })
        }
      >
        Usar datos sugeridos
      </Button>
    </div>
  )
}

const asInput = (cents: number | null) => (cents === null ? '' : centsToInput(cents))
const ocrLabels: Record<InvoiceOcrResult['fields'][number]['key'], string> = {
  issuerName: 'Emisor',
  issuerTaxId: 'NIF del emisor',
  issuerCountry: 'País del emisor',
  recipientName: 'Destinatario',
  recipientTaxId: 'NIF del destinatario',
  number: 'Número',
  issueDate: 'Fecha de emisión',
  operationDate: 'Fecha de operación',
  receivedDate: 'Fecha de recepción',
  currency: 'Moneda',
  concept: 'Concepto',
  total: 'Total',
  purchaseReference: 'Pedido',
  deliveryReference: 'Albarán',
  rectifiedReference: 'Factura rectificada',
  withholding: 'Retención',
}
