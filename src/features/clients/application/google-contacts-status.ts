import { queryOptions } from '@tanstack/react-query'

import { contactsStatus } from './google-contacts-api'

export function contactsStatusQuery(tenantId: string, userId: string | undefined) {
  return queryOptions({
    queryKey: ['settings', 'google-contacts', tenantId, userId],
    queryFn: ({ signal }) => contactsStatus(tenantId, signal),
    enabled: Boolean(tenantId && userId),
    staleTime: 0,
    retry: false,
  })
}
