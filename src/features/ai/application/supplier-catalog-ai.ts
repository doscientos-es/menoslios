import type { SupplierCatalogSource } from '../domain/supplier-catalog-suggestion'
import { aiDocument, requestSuggestion } from '../infrastructure/ai-api'

export async function readSupplierCatalogPdf(
  tenantId: string,
  supplier: SupplierCatalogSource,
  file: File,
  signal: AbortSignal,
) {
  if (!file.name.toLowerCase().endsWith('.pdf') || (file.type && file.type !== 'application/pdf'))
    throw new Error('Selecciona el PDF de una factura o un presupuesto.')
  const source = file.type ? file : new File([file], file.name, { type: 'application/pdf' })
  const document = await aiDocument(source)
  signal.throwIfAborted()
  return requestSuggestion(
    tenantId,
    { task: 'supplier-catalog', supplier, document: { ...document, mimeType: 'application/pdf' } },
    signal,
  )
}
