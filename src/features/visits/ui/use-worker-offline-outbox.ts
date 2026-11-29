import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { browserOnline } from '@/shared/lib/use-browser-online'

import { flushAutomaticWorkerReports } from '../application/worker-offline-outbox'
import { listenForWorkerPackChange } from '../application/worker-offline-pack'

type Delivery = Awaited<ReturnType<typeof flushAutomaticWorkerReports>>

export function useWorkerOfflineOutbox(
  userId: string | null | undefined,
  tenantId: string | null | undefined,
  openReportId: string | null,
  online: boolean,
) {
  const queryClient = useQueryClient()
  const [delivery, setDelivery] = useState<Delivery | null>(null)

  useEffect(() => {
    if (!userId || !tenantId || !online) return
    let canceled = false
    let running = false
    let timeout: number | undefined
    const active = () => !canceled && browserOnline() && document.visibilityState === 'visible'
    const resume = () => {
      if (!active() || running) return
      window.clearTimeout(timeout)
      timeout = window.setTimeout(() => {
        if (!active() || running) return
        running = true
        const flush = () => flushAutomaticWorkerReports({ userId, tenantId, openReportId, active })
        const deliveries =
          typeof navigator.locks === 'object'
            ? navigator.locks.request(
                'menoslios-visit-report-outbox',
                { ifAvailable: true },
                (lock) => (lock ? flush() : null),
              )
            : flush()
        void deliveries
          .then((result) => {
            if (!active() || !result || (!result.received && !result.needsReview)) return
            setDelivery(result)
            if (result.received)
              void queryClient.invalidateQueries({ queryKey: ['visit-report', tenantId] })
          })
          .catch(() => {})
          .finally(() => {
            running = false
          })
      }, 0)
    }

    const unsubscribe = listenForWorkerPackChange(resume)
    document.addEventListener('visibilitychange', resume)
    resume()
    return () => {
      canceled = true
      window.clearTimeout(timeout)
      unsubscribe()
      document.removeEventListener('visibilitychange', resume)
    }
  }, [online, openReportId, queryClient, tenantId, userId])

  return delivery
}
