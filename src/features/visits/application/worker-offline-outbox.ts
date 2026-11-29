import {
  markQueuedReportIssue,
  queuedReportDeliveryIssue,
  sendQueuedVisitReport,
} from './send-queued-visit-report'
import {
  readVisitReportLocalDraft,
  removeVisitReportLocalDraft,
  visitReportDraftKey,
} from './visit-report-local-draft'
import {
  notifyWorkerReceipt,
  readWorkerOfflinePack,
  readWorkerOfflinePackForSdk,
} from './worker-offline-pack'

export async function flushAutomaticWorkerReports({
  userId,
  tenantId,
  openReportId,
  active,
}: {
  userId: string
  tenantId: string
  openReportId: string | null
  active: () => boolean
}) {
  const result = { received: 0, needsReview: 0 }
  if (!active()) return result
  const pack = await readWorkerOfflinePackForSdk()
  if (!pack?.autoSend || pack.userId !== userId || pack.tenantId !== tenantId) return result

  function samePack() {
    const latest = readWorkerOfflinePack()
    return (
      latest?.autoSend &&
      latest.userId === userId &&
      latest.tenantId === tenantId &&
      latest.preparedAt === pack?.preparedAt
    )
  }

  for (const { id } of pack.visits) {
    if (!active() || !samePack()) break
    if (id === openReportId) continue
    const key = visitReportDraftKey(userId, tenantId, id)
    const draft = readVisitReportLocalDraft(key)
    if (draft?.delivery !== 'queued' || !draft.automatic || draft.visitDay !== pack.date) continue

    function stillActive() {
      return Boolean(
        active() &&
        samePack() &&
        readVisitReportLocalDraft(key)?.operationId === draft?.operationId,
      )
    }

    try {
      const receipt = await sendQueuedVisitReport({
        tenantId,
        userId,
        visitId: id,
        day: pack.date,
        draft,
        stillActive,
      })
      if (!stillActive()) continue
      if (receipt.state === 'conflict') {
        markQueuedReportIssue(key, draft.operationId, 'review')
        result.needsReview++
        continue
      }
      removeVisitReportLocalDraft(key, draft.operationId)
      result.received++
    } catch (error) {
      if (!stillActive()) continue
      // Keep the same operation (including its receipt key). Definitive failures stop auto-send.
      markQueuedReportIssue(key, draft.operationId, queuedReportDeliveryIssue(error))
      result.needsReview++
    }
  }

  const canNotify = () =>
    Boolean(active() && samePack() && readWorkerOfflinePack()?.notifyOnReceipt)
  if (result.received && canNotify()) void notifyWorkerReceipt(canNotify)
  return result
}
