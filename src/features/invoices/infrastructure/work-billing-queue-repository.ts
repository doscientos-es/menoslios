import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

import type { WorkBillingOrder } from '../domain/work-billing-queue'
import { queryWorkBillingQueue } from './work-billing-queue-query'
export function listWorkBillingQueue(
  tenantId: string,
  page = 0,
  workId?: string,
  order: WorkBillingOrder = 'prioridad',
) {
  return queryWorkBillingQueue(createBrowserSupabaseClient(), tenantId, page, workId, order)
}
