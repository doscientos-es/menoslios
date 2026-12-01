import {
  fieldEntryQueueKey,
  readFieldEntryQueue,
} from '@/features/field-entries/application/field-entry-queue'
import {
  readVisitIncidentQueue,
  visitIncidentQueueKey,
} from '@/features/incidents/application/incident-queue'

import { transitionServiceVisit } from './visit-actions'
import { countPendingVisitPhotos } from './visit-photo-queue'
import { readVisitReportLocalDraft, visitReportDraftKey } from './visit-report-local-draft'
import {
  listPendingWorkerVisitCompletions,
  markPendingWorkerVisitCompletionIssue,
  readPendingWorkerVisitCompletion,
  removePendingWorkerVisitCompletion,
  workerVisitCompletionKey,
} from './worker-visit-completion-queue'

export type WorkerVisitCompletionDelivery = {
  completed: number
  waiting: number
  needsReview: number
}

function needsReview(error: unknown) {
  return /no tienes permiso|visita no encontrada|cambió en otra sesión|transición de visita no permitida|clave de operación ya se utilizó|empresa no puede cambiar visitas/i.test(
    error instanceof Error ? error.message : String(error),
  )
}

export async function flushPendingWorkerVisitCompletions({
  userId,
  tenantId,
  openReportId,
  active,
}: {
  userId: string
  tenantId: string
  openReportId: string | null
  active: () => boolean
}): Promise<WorkerVisitCompletionDelivery> {
  const result = { completed: 0, waiting: 0, needsReview: 0 }
  if (!active()) return result

  for (const item of listPendingWorkerVisitCompletions(userId, tenantId)) {
    if (!active()) break
    const key = workerVisitCompletionKey(userId, tenantId, item.visitId)
    const isCurrent = () =>
      active() && readPendingWorkerVisitCompletion(key)?.operationId === item.operationId
    if (!isCurrent()) continue
    if (item.issue === 'review') {
      result.needsReview += 1
      continue
    }
    if (item.visitId === openReportId) {
      result.waiting += 1
      continue
    }

    try {
      const photos = await countPendingVisitPhotos(userId, tenantId)
      const hasLocalWork =
        (photos.get(item.visitId) ?? 0) > 0 ||
        readVisitIncidentQueue(visitIncidentQueueKey(userId, tenantId, item.visitId)).length > 0 ||
        readFieldEntryQueue(fieldEntryQueueKey(userId, tenantId, item.visitId)).length > 0 ||
        readVisitReportLocalDraft(visitReportDraftKey(userId, tenantId, item.visitId)) !== null
      if (!isCurrent()) continue
      if (hasLocalWork) {
        result.waiting += 1
        continue
      }

      await transitionServiceVisit({
        tenantId,
        visitId: item.visitId,
        expectedUpdatedAt: item.expectedUpdatedAt,
        nextStatus: 'completed',
        reason: '',
        operationId: item.operationId,
      })
      if (isCurrent() && removePendingWorkerVisitCompletion(item)) result.completed += 1
    } catch (error) {
      if (!isCurrent()) continue
      const issue = needsReview(error) ? 'review' : 'retry'
      if (markPendingWorkerVisitCompletionIssue(item, issue)) {
        if (issue === 'review') result.needsReview += 1
        else result.waiting += 1
      }
    }
  }
  return result
}
