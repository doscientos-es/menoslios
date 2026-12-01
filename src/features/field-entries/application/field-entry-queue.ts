import { localVisitQueueCounts } from '@/shared/lib/local-visit-queue-counts'

import { isMaterialKind } from '../domain/material-quantity'
import type { FieldEntryKind } from './field-entry-actions'

export type PendingFieldEntry = {
  operationId: string
  kind: FieldEntryKind
  description: string
  quantity: number
  unit: string
  occurredAt: string
  supersedesId: string | null
  officeReviewRequested?: boolean
}

const prefix = 'abaco:field-entry-queue:v1:'
const changedEvent = 'menoslios:field-entry-queue-changed'
const kinds = new Set<FieldEntryKind>([
  'labor',
  'travel',
  'material',
  'spare',
  'product',
  'corrective_action',
])

export function fieldEntryQueueKey(userId: string, tenantId: string, visitId: string) {
  return `${prefix}${userId}:${tenantId}:${visitId}`
}

export function readFieldEntryQueue(key: string): PendingFieldEntry[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (!Array.isArray(value)) return []
    return value.filter(
      (item): item is PendingFieldEntry =>
        item !== null &&
        typeof item === 'object' &&
        typeof item.operationId === 'string' &&
        kinds.has(item.kind) &&
        typeof item.description === 'string' &&
        typeof item.quantity === 'number' &&
        Number.isFinite(item.quantity) &&
        typeof item.unit === 'string' &&
        typeof item.occurredAt === 'string' &&
        (item.supersedesId === null || typeof item.supersedesId === 'string') &&
        (item.officeReviewRequested === undefined ||
          (typeof item.officeReviewRequested === 'boolean' && isMaterialKind(item.kind))),
    )
  } catch {
    return []
  }
}

export function writeFieldEntryQueue(key: string, queue: PendingFieldEntry[]) {
  try {
    localStorage.setItem(key, JSON.stringify(queue))
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(changedEvent))
    return true
  } catch {
    return false
  }
}

export function listenForPendingFieldEntryChanges(listener: () => void) {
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

export function clearFieldEntryQueues() {
  try {
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const key = localStorage.key(index)
      if (key?.startsWith(prefix)) localStorage.removeItem(key)
    }
  } catch {
    // Storage can be unavailable in private browsing.
  }
}

export function countPendingFieldEntries(userId: string, tenantId: string) {
  return localVisitQueueCounts(fieldEntryQueueKey(userId, tenantId, ''), readFieldEntryQueue)
}
