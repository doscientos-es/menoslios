import type { InvoiceDraftSource } from '../domain/invoice-draft'

export {
  createMilestoneInvoiceDraft,
  createWorkExtraInvoiceDraft,
  issueInvoiceDraft,
  listOpenInvoiceDrafts,
  listOpenMilestoneDraftsForEstimate,
  updateInvoiceDraft,
} from '../infrastructure/invoice-draft-repository'

export function invoiceDraftsQueryKey(source: InvoiceDraftSource, tenantId: string) {
  return [`invoice-${source.replaceAll('_', '-')}-drafts`, tenantId] as const
}
