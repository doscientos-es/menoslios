import { z } from 'zod'

import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

export const projectHistoryCategory = z.enum(['change', 'communication'])
export const projectContactChannel = z.enum(['phone', 'whatsapp', 'email', 'meeting', 'other'])
type HistoryCategory = z.infer<typeof projectHistoryCategory>
export type ProjectContactChannel = z.infer<typeof projectContactChannel>

const historyEntry = z.object({
  event_id: z.string(),
  occurred_at: z.string().datetime({ offset: true }),
  category: projectHistoryCategory,
  kind: z.string(),
  detail: z.string().nullable(),
  actor_id: z.string().uuid().nullable(),
  channel: projectContactChannel.nullable(),
  invoice_id: z.string().uuid().nullable(),
  previous_state: z.string().nullable(),
  next_state: z.string().nullable(),
})
const historyPage = z.array(historyEntry)
export type ProjectHistoryEntry = z.infer<typeof historyEntry>
export type ProjectHistoryCursor = Pick<ProjectHistoryEntry, 'event_id' | 'occurred_at'>

const pageSize = 20

export async function listProjectHistory(
  tenantId: string,
  estimateId: string,
  category: HistoryCategory | null,
  cursor: ProjectHistoryCursor | null,
) {
  const { data, error } = await createBrowserSupabaseClient().rpc('list_project_history', {
    p_tenant_id: tenantId,
    p_estimate_id: estimateId,
    p_category: category,
    p_before_at: cursor?.occurred_at ?? null,
    p_before_id: cursor?.event_id ?? null,
  })
  if (error) throw new Error(error.message)
  const rows = historyPage.parse(data)
  return {
    entries: rows.slice(0, pageSize),
    nextCursor: rows.length > pageSize ? rows[pageSize - 1] : undefined,
  }
}

export async function recordProjectContact({
  tenantId,
  estimateId,
  operationId,
  occurredAt,
  channel,
  detail,
}: {
  tenantId: string
  estimateId: string
  operationId: string
  occurredAt: string
  channel: ProjectContactChannel
  detail: string
}) {
  const { error } = await createBrowserSupabaseClient().from('project_history_entries').upsert(
    {
      id: operationId,
      tenant_id: tenantId,
      estimate_id: estimateId,
      occurred_at: occurredAt,
      channel,
      detail: detail.trim(),
    },
    { onConflict: 'id', ignoreDuplicates: true, defaultToNull: false },
  )
  if (error) throw new Error(error.message)
}
