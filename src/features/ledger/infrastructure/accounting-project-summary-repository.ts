import { z } from 'zod'

import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { fetchAllPages } from '@/shared/lib/supabase/fetch-all-pages'

import { calculateProjectProfitability, type AccountingProject } from '../domain/accounting-project'
import { loadUnallocatedProjectExpenses } from './project-expenses-repository'

const cents = z.number().int().safe()
const summarySchema = z.object({
  actualCostCents: cents,
  activeCostCount: z.number().int().nonnegative(),
  billedNetCents: cents,
  collectedGrossCents: cents,
  invoiceCount: z.number().int().nonnegative(),
  costsReviewed: z.boolean().optional(),
})
const invoiceSchema = z.object({
  total_cents: cents,
  vat_rate: z.number().nonnegative(),
  paid_cents: cents,
})

/** The list uses existing aggregate RPCs; full histories are loaded only on opening a project. */
export async function loadProjectSummary(
  tenantId: string,
  project: Pick<AccountingProject, 'id' | 'targets'>,
  db = createBrowserSupabaseClient(),
) {
  const summaries = await Promise.all(
    project.targets.map(async (target) => {
      const work = target.kind === 'work'
      const { data, error } = await db.rpc(
        work ? 'work_profitability_summary' : 'contract_profitability_summary',
        {
          p_tenant_id: tenantId,
          ...(work ? { p_work_order_id: target.id } : { p_contract_id: target.id }),
        },
      )
      if (error) throw new Error(error.message)
      const summary = summarySchema.parse(data)
      return { ...summary, reviewed: !work || summary.costsReviewed === true }
    }),
  )
  const directExpenses = await loadUnallocatedProjectExpenses(tenantId, project.id, db)
  const totals = summaries.reduce(
    (sum, item) => ({
      billedCents: sum.billedCents + item.billedNetCents,
      collectedCents: sum.collectedCents + item.collectedGrossCents,
      costCents: sum.costCents + item.actualCostCents,
      costCount: sum.costCount + item.activeCostCount,
      invoiceCount: sum.invoiceCount + item.invoiceCount,
    }),
    {
      billedCents: 0,
      collectedCents: 0,
      costCents: directExpenses.reduce((sum, item) => sum + item.netCents, 0),
      costCount: directExpenses.length,
      invoiceCount: 0,
    },
  )
  if (summaries.length !== 1) {
    const rows = await fetchAllPages<unknown>(
      (from, to) =>
        db
          .from('invoices')
          .select('id,total_cents,vat_rate,paid_cents')
          .eq('tenant_id', tenantId)
          .eq('estimate_id', project.id)
          .order('id')
          .range(from, to),
      undefined,
      { continueUntilEmpty: true },
    )
    // Each target RPC includes the original estimate invoices. Count that shared origin once.
    const adjustment = 1 - summaries.length
    for (const invoice of z.array(invoiceSchema).parse(rows)) {
      totals.billedCents +=
        adjustment * Math.round((invoice.total_cents * 100) / (100 + invoice.vat_rate))
      totals.collectedCents += adjustment * invoice.paid_cents
      totals.invoiceCount += adjustment
    }
  }
  const costsReviewed = summaries.length > 0 && summaries.every((item) => item.reviewed)
  const hasContracts = project.targets.some((target) => target.kind === 'contract')
  return {
    ...calculateProjectProfitability({
      ...totals,
      hasInvoices: totals.invoiceCount > 0,
      hasCosts: totals.costCount > 0,
      costsReviewed,
      hasContracts,
    }),
    costsReviewed,
    hasContracts,
  }
}
