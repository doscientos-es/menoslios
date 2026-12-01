import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { listenForPendingFieldEntryChanges } from '@/features/field-entries/application/field-entry-queue'
import { listenForPendingVisitIncidentChanges } from '@/features/incidents/application/incident-queue'
import { browserOnline } from '@/shared/lib/use-browser-online'

import { listenForPendingVisitPhotoChanges } from '../application/visit-photo-queue'
import { listenToVisitReportLocalDrafts } from '../application/visit-report-local-draft'
import { flushPendingWorkerVisitCompletions } from '../application/worker-visit-completion-outbox'
import {
  listenForWorkerVisitCompletionChanges,
  listPendingWorkerVisitCompletions,
  type PendingWorkerVisitCompletion,
} from '../application/worker-visit-completion-queue'

type Delivery = Awaited<ReturnType<typeof flushPendingWorkerVisitCompletions>>

export function useWorkerVisitCompletionOutbox(
  userId: string | null | undefined,
  tenantId: string | null | undefined,
  openReportId: string | null,
  online: boolean,
) {
  const queryClient = useQueryClient()
  const [pendingSnapshot, setPendingSnapshot] = useState<{
    scope: string
    items: PendingWorkerVisitCompletion[]
  } | null>(null)
  const [deliverySnapshot, setDeliverySnapshot] = useState<{
    scope: string
    result: Delivery
  } | null>(null)
  const scope = userId && tenantId ? `${tenantId}:${userId}` : null

  useEffect(() => {
    if (!userId || !tenantId) {
      return
    }

    let canceled = false
    let running = false
    let timeout: number | undefined
    const active = () => !canceled && browserOnline() && document.visibilityState === 'visible'
    const refresh = () => {
      if (!canceled)
        setPendingSnapshot({
          scope: `${tenantId}:${userId}`,
          items: listPendingWorkerVisitCompletions(userId, tenantId),
        })
    }
    const resume = () => {
      refresh()
      if (!online || !active() || running) return
      window.clearTimeout(timeout)
      timeout = window.setTimeout(() => {
        if (!active() || running) return
        running = true
        const flush = () =>
          flushPendingWorkerVisitCompletions({ userId, tenantId, openReportId, active })
        const deliveryPromise =
          typeof navigator.locks === 'object'
            ? navigator.locks.request(
                'menoslios-visit-completion-outbox',
                { ifAvailable: true },
                (lock) => (lock ? flush() : null),
              )
            : flush()

        void deliveryPromise
          .then((result) => {
            if (!active() || !result) return
            if (result.completed || result.waiting || result.needsReview)
              setDeliverySnapshot({ scope: `${tenantId}:${userId}`, result })
            if (result.completed)
              void queryClient.invalidateQueries({ queryKey: ['my-visits', tenantId] })
          })
          .catch(() => {})
          .finally(() => {
            running = false
            refresh()
          })
      }, 0)
    }

    const unsubscribe = [
      listenForWorkerVisitCompletionChanges(resume),
      listenForPendingFieldEntryChanges(resume),
      listenForPendingVisitIncidentChanges(resume),
      listenForPendingVisitPhotoChanges(resume),
      listenToVisitReportLocalDrafts(resume),
    ]
    const interval = window.setInterval(resume, 30_000)
    window.addEventListener('online', resume)
    window.addEventListener('focus', resume)
    document.addEventListener('visibilitychange', resume)
    refresh()
    resume()

    return () => {
      canceled = true
      window.clearTimeout(timeout)
      window.clearInterval(interval)
      window.removeEventListener('online', resume)
      window.removeEventListener('focus', resume)
      document.removeEventListener('visibilitychange', resume)
      unsubscribe.forEach((stop) => stop())
    }
  }, [online, openReportId, queryClient, tenantId, userId])

  return {
    pending: scope && pendingSnapshot?.scope === scope ? pendingSnapshot.items : [],
    delivery: scope && deliverySnapshot?.scope === scope ? deliverySnapshot.result : null,
  }
}
