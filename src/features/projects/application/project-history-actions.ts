import { infiniteQueryOptions } from '@tanstack/react-query'
import type { z } from 'zod'

import {
  listProjectHistory,
  type ProjectHistoryCursor,
  type projectHistoryCategory,
} from '../infrastructure/project-history-repository'

export type ProjectHistoryFilter = z.infer<typeof projectHistoryCategory> | 'all'

export const projectHistoryKey = (tenantId: string, estimateId: string) =>
  ['project-history', tenantId, estimateId] as const

export const projectHistoryQuery = (
  tenantId: string,
  estimateId: string,
  filter: ProjectHistoryFilter,
) =>
  infiniteQueryOptions({
    queryKey: [...projectHistoryKey(tenantId, estimateId), filter],
    initialPageParam: null as ProjectHistoryCursor | null,
    queryFn: ({ pageParam }) =>
      listProjectHistory(tenantId, estimateId, filter === 'all' ? null : filter, pageParam),
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    retry: false,
  })

export {
  projectContactChannel,
  recordProjectContact,
  type ProjectContactChannel,
  type ProjectHistoryEntry,
} from '../infrastructure/project-history-repository'
