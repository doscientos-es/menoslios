import { validDraftVisitDay } from './visit-report-local-draft'

export type WorkerVisitCompletionIssue = 'retry' | 'review'

export type PendingWorkerVisitCompletion = {
  userId: string
  tenantId: string
  visitId: string
  visitDay: string
  expectedUpdatedAt: string
  operationId: string
  queuedAt: number
  issue?: WorkerVisitCompletionIssue
}

const prefix = 'menoslios:worker-visit-completion:v1:'
const changedEvent = 'menoslios:worker-visit-completion-changed'

export function workerVisitCompletionKey(userId: string, tenantId: string, visitId: string) {
  return `${prefix}${userId}:${tenantId}:${visitId}`
}

function changed() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(changedEvent))
}

export function listenForWorkerVisitCompletionChanges(listener: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === null || event.key.startsWith(prefix)) listener()
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener(changedEvent, listener)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(changedEvent, listener)
  }
}

export function readPendingWorkerVisitCompletion(key: string): PendingWorkerVisitCompletion | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (!value || typeof value !== 'object') return null
    const item = value as Partial<PendingWorkerVisitCompletion>
    if (
      typeof item.userId !== 'string' ||
      typeof item.tenantId !== 'string' ||
      typeof item.visitId !== 'string' ||
      !validDraftVisitDay(item.visitDay) ||
      typeof item.expectedUpdatedAt !== 'string' ||
      !Number.isFinite(Date.parse(item.expectedUpdatedAt)) ||
      typeof item.operationId !== 'string' ||
      !item.operationId ||
      typeof item.queuedAt !== 'number' ||
      !Number.isSafeInteger(item.queuedAt) ||
      (item.issue !== undefined && item.issue !== 'retry' && item.issue !== 'review')
    )
      return null
    if (key !== workerVisitCompletionKey(item.userId, item.tenantId, item.visitId)) return null
    return {
      userId: item.userId,
      tenantId: item.tenantId,
      visitId: item.visitId,
      visitDay: item.visitDay,
      expectedUpdatedAt: item.expectedUpdatedAt,
      operationId: item.operationId,
      queuedAt: item.queuedAt,
      ...(item.issue ? { issue: item.issue } : {}),
    }
  } catch {
    return null
  }
}

export function listPendingWorkerVisitCompletions(userId: string, tenantId: string) {
  const scope = workerVisitCompletionKey(userId, tenantId, '')
  const pending: PendingWorkerVisitCompletion[] = []
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index)
      if (!key?.startsWith(scope) || !key.slice(scope.length)) continue
      const item = readPendingWorkerVisitCompletion(key)
      if (item?.userId === userId && item.tenantId === tenantId) pending.push(item)
    }
  } catch {
    // Storage can be unavailable; never infer or send a completion without its durable intent.
  }
  return pending
}

export function savePendingWorkerVisitCompletion(
  input: Omit<PendingWorkerVisitCompletion, 'queuedAt' | 'issue'>,
) {
  const key = workerVisitCompletionKey(input.userId, input.tenantId, input.visitId)
  const existing = readPendingWorkerVisitCompletion(key)
  if (existing) {
    if (existing.expectedUpdatedAt === input.expectedUpdatedAt) return existing
    throw new Error(
      'Ya hay una finalización pendiente para esta visita. Revísala antes de cambiarla.',
    )
  }
  const pending: PendingWorkerVisitCompletion = { ...input, queuedAt: Date.now() }
  try {
    localStorage.setItem(key, JSON.stringify(pending))
    if (readPendingWorkerVisitCompletion(key)?.operationId !== pending.operationId) {
      localStorage.removeItem(key)
      throw new Error('No se pudo conservar la finalización en este dispositivo.')
    }
    changed()
    return pending
  } catch (error) {
    throw error instanceof Error
      ? error
      : new Error('No se pudo conservar la finalización en este dispositivo.')
  }
}

export function markPendingWorkerVisitCompletionIssue(
  item: PendingWorkerVisitCompletion,
  issue: WorkerVisitCompletionIssue,
) {
  const key = workerVisitCompletionKey(item.userId, item.tenantId, item.visitId)
  if (readPendingWorkerVisitCompletion(key)?.operationId !== item.operationId) return false
  try {
    localStorage.setItem(key, JSON.stringify({ ...item, issue }))
    changed()
    return true
  } catch {
    return false
  }
}

export function retryPendingWorkerVisitCompletion(item: PendingWorkerVisitCompletion) {
  const key = workerVisitCompletionKey(item.userId, item.tenantId, item.visitId)
  if (readPendingWorkerVisitCompletion(key)?.operationId !== item.operationId) return false
  try {
    const { issue: _issue, ...retry } = item
    localStorage.setItem(key, JSON.stringify(retry))
    changed()
    return true
  } catch {
    return false
  }
}

export function removePendingWorkerVisitCompletion(item: PendingWorkerVisitCompletion) {
  const key = workerVisitCompletionKey(item.userId, item.tenantId, item.visitId)
  if (readPendingWorkerVisitCompletion(key)?.operationId !== item.operationId) return false
  try {
    localStorage.removeItem(key)
    changed()
    return true
  } catch {
    return false
  }
}
