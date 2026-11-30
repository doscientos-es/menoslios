export { useAiAccess } from './application/ai-access'
export type { ClientProposal, EstimateDraftProposal } from './domain/chat-tools'
export type { ClientProgress } from './ui/chat-context'
export {
  appendEstimateSuggestion,
  isCompleteEstimateSuggestion,
  type EstimateSuggestion,
  applyReceiptSuggestion,
  resetReceiptAutofill,
  type ReceiptFields,
} from './domain/suggestions'
export { AiTestSettings } from './ui/ai-test-settings'
export { AiChatProvider, useAiChat } from './ui/chat-context'
export { useEstimateReviews } from './ui/estimate-reviews-context'
export { ReceiptAiReview } from './ui/receipt-ai-review'
