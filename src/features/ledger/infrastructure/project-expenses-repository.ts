import { z } from 'zod'

import { ledgerEconomicCostCents } from '@/shared/domain/estimate'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { fetchAllPages } from '@/shared/lib/supabase/fetch-all-pages'
import { ledgerFromRow } from '@/shared/store/supabase-mappers'

import { activeProjectEvents } from '../domain/accounting-project'

export const projectExpenseLedgerColumns =
  'id,tenant_id,kind,estimate_id,entry_date,concept,category,amount_cents,vat_rate,vat_breakdown,supplier_fiscal'

async function loadProjectExpenses(
  tenantId: string,
  estimateId: string,
  db = createBrowserSupabaseClient(),
) {
  const rows = await fetchAllPages<Record<string, unknown> & { id: string }>(
    (from, to) =>
      db
        .from('ledger_entries')
        .select(projectExpenseLedgerColumns)
        .eq('tenant_id', tenantId)
        .eq('kind', 'expense')
        .eq('estimate_id', estimateId)
        .order('id')
        .range(from, to),
    undefined,
    { continueUntilEmpty: true },
  )
  return rows.map(ledgerFromRow).sort((a, b) => b.date.localeCompare(a.date))
}

const allocationSchema = z.array(
  z.object({
    id: z.string(),
    ledger_entry_id: z.string(),
    reversal_of: z.string().nullable(),
    net_cents: z.number().int().safe(),
  }),
)

export async function loadUnallocatedProjectExpenses(
  tenantId: string,
  estimateId: string,
  db = createBrowserSupabaseClient(),
) {
  const entries = await loadProjectExpenses(tenantId, estimateId, db)
  const allocated = new Map<string, number>()
  for (let offset = 0; offset < entries.length; offset += 100) {
    const ids = entries.slice(offset, offset + 100).map((entry) => entry.id)
    const rows = await fetchAllPages<unknown>(
      (from, to) =>
        db
          .from('ledger_expense_allocations')
          .select('id,ledger_entry_id,reversal_of,net_cents')
          .eq('tenant_id', tenantId)
          .in('ledger_entry_id', ids)
          .order('id')
          .range(from, to),
      undefined,
      { continueUntilEmpty: true },
    )
    for (const row of activeProjectEvents(allocationSchema.parse(rows))) {
      allocated.set(row.ledger_entry_id, (allocated.get(row.ledger_entry_id) ?? 0) + row.net_cents)
    }
  }
  return entries.flatMap((entry) => {
    const remaining = ledgerEconomicCostCents(entry) - (allocated.get(entry.id) ?? 0)
    return remaining === 0 ? [] : [{ entry, netCents: remaining }]
  })
}
