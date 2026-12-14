import { estimateTotalCents, paidForEstimate } from '@/shared/domain/estimate'
import type { Estimate, Invoice, LedgerEntry } from '@/shared/domain/types'

/**
 * Accepted work that has not been invoiced yet. Money already invoiced is excluded, so the
 * figure never overlaps with what the receivables widget shows as "por cobrar".
 * Maintenance contracts bill by period and are not part of a one-off price.
 */
export function acceptedPendingInvoicing(
  estimates: readonly Estimate[],
  invoices: readonly Pick<Invoice, 'estimateId' | 'totalCents'>[],
  ledger: LedgerEntry[],
): number {
  const invoiced = new Map<string, number>()
  for (const invoice of invoices) {
    if (invoice.estimateId)
      invoiced.set(invoice.estimateId, (invoiced.get(invoice.estimateId) ?? 0) + invoice.totalCents)
  }
  return estimates
    .filter(
      (estimate) => estimate.status === 'accepted' && estimate.conversionDestination !== 'contract',
    )
    .reduce((sum, estimate) => {
      const settled = Math.max(invoiced.get(estimate.id) ?? 0, paidForEstimate(estimate.id, ledger))
      return sum + Math.max(0, estimateTotalCents(estimate) - settled)
    }, 0)
}

/** Newest first. Ties keep a stable order so the list does not depend on how rows were loaded. */
export function latestEstimates(estimates: readonly Estimate[], limit: number): Estimate[] {
  return [...estimates]
    .sort(
      (a, b) =>
        b.createdAt.localeCompare(a.createdAt) ||
        b.number.localeCompare(a.number) ||
        a.id.localeCompare(b.id),
    )
    .slice(0, limit)
}
