import type { SupplierCatalogSource } from './supplier-catalog-suggestion'

export const maxAiDocumentBytes = 2_000_000

export type AiDocument = {
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp'
  data: string
}
export type AiImage = Omit<AiDocument, 'mimeType'> & {
  mimeType: Exclude<AiDocument['mimeType'], 'application/pdf'>
}

export type AiRequest =
  | { task: 'receipt'; document: AiDocument }
  | { task: 'supplier-invoice'; document: AiDocument }
  | {
      task: 'supplier-catalog'
      supplier?: SupplierCatalogSource | undefined
      document: AiDocument & { mimeType: 'application/pdf' }
    }
  | { task: 'visit-report'; visitId: string; note: string; images?: AiImage[] | undefined }
  | {
      task: 'estimate'
      messages: { role: 'user' | 'model'; text: string }[]
      document?: AiDocument
    }
