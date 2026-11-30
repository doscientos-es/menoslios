export { useAiAccess } from './application/ai-access'
export type { ClientProposal } from './domain/chat-tools'
export type { ClientProgress } from './ui/chat-context'
export {
  applyReceiptSuggestion,
  resetReceiptAutofill,
  type ReceiptFields,
} from './domain/suggestions'
export { AiTestSettings } from './ui/ai-test-settings'
export { AiChatProvider, useAiChat } from './ui/chat-context'
export { ReceiptAiReview } from './ui/receipt-ai-review'
export { requestVisitReportSuggestion, useAiVisitReportAccess } from './application/visit-report-ai'
export {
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
