export { useAiAccess } from './application/ai-access'
export { readSupplierCatalogPdf } from './application/supplier-catalog-ai'
export {
  supplierCatalogSources,
  type SupplierCatalogSource,
  type SupplierCatalogSuggestion,
} from './domain/supplier-catalog-suggestion'
export {
  estimateDraftProposalSchema,
  type ClientProposal,
  type EstimateDraftProposal,
} from './domain/chat-tools'
export type { ClientProgress } from './ui/chat-context'
export {
  appendEstimateSuggestion,
  isCompleteEstimateSuggestion,
  type EstimateSuggestion,
  applyReceiptSuggestion,
  resetReceiptAutofill,
  type ReceiptFields,
  type ReceiptMaterialSuggestion,
  type ReceiptSuggestion,
} from './domain/suggestions'
export { AiTestSettings } from './ui/ai-test-settings'
export { AiChatProvider, useAiChat } from './ui/chat-context'
export { useEstimateReviews } from './ui/estimate-reviews-context'
export { ReceiptAiReview } from './ui/receipt-ai-review'
export { requestVisitReportSuggestion, useAiVisitReportAccess } from './application/visit-report-ai'
export {
  visitReportDetailLimit,
  visitReportPhotoLimit,
  visitReportSourceLimit,
  visitReportSuggestionLimit,
  type VisitReportSuggestion,
} from './domain/visit-report-suggestion'

export async function suggestReminderTone(
  tenantId: string,
  instruction: string,
  signal: AbortSignal,
) {
  const { requestReminderTone } = await import('./infrastructure/request-reminder-tone')
  return requestReminderTone(tenantId, instruction, signal)
}

export { VisitReportVoice } from './ui/visit-report-voice'

export { createReceiptAnalysis } from './application/receipt-analysis'
