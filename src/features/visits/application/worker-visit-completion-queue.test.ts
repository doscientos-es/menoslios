import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  listPendingWorkerVisitCompletions,
  listenForWorkerVisitCompletionChanges,
  readPendingWorkerVisitCompletion,
  removePendingWorkerVisitCompletion,
  retryPendingWorkerVisitCompletion,
  savePendingWorkerVisitCompletion,
  workerVisitCompletionKey,
} from './worker-visit-completion-queue'

describe('offline visit completion queue', () => {
  const values = new Map<string, string>()
  const input = {
    userId: 'worker',
    tenantId: 'company',
    visitId: 'visit',
    visitDay: '2026-11-29',
    expectedUpdatedAt: '2026-11-29T09:00:00Z',
    operationId: 'stable-operation',
  }

  beforeEach(() => {
    values.clear()
    vi.stubGlobal('localStorage', {
      get length() {
        return values.size
      },
      key: (index: number) => [...values.keys()][index] ?? null,
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    })
    vi.stubGlobal('window', new EventTarget())
  })
  afterEach(() => vi.unstubAllGlobals())

  it('persists one scoped intent and preserves its idempotency key on repeated confirmation', () => {
    const queued = savePendingWorkerVisitCompletion(input)
    expect(savePendingWorkerVisitCompletion({ ...input, operationId: 'different' })).toEqual(queued)
    expect(listPendingWorkerVisitCompletions('worker', 'company')).toEqual([queued])
    expect(listPendingWorkerVisitCompletions('other', 'company')).toEqual([])
    expect(
      readPendingWorkerVisitCompletion(workerVisitCompletionKey('worker', 'other', 'visit')),
    ).toBeNull()
    expect(() =>
      savePendingWorkerVisitCompletion({ ...input, expectedUpdatedAt: '2026-11-29T10:00:00Z' }),
    ).toThrow(/Ya hay una finalización pendiente/)
  })

  it('notifies listeners and only retries or removes the exact queued operation', () => {
    const listener = vi.fn()
    const unsubscribe = listenForWorkerVisitCompletionChanges(listener)
    const queued = savePendingWorkerVisitCompletion(input)
    expect(listener).toHaveBeenCalledOnce()
    expect(removePendingWorkerVisitCompletion({ ...queued, operationId: 'newer' })).toBe(false)
    expect(retryPendingWorkerVisitCompletion({ ...queued, issue: 'review' })).toBe(true)
    expect(
      readPendingWorkerVisitCompletion(workerVisitCompletionKey('worker', 'company', 'visit')),
    ).toMatchObject({ operationId: input.operationId })
    expect(removePendingWorkerVisitCompletion(queued)).toBe(true)
    expect(listener).toHaveBeenCalledTimes(3)
    unsubscribe()
  })

  it('rejects malformed, invalid-date and mismatched-scope records', () => {
    const key = workerVisitCompletionKey('worker', 'company', 'visit')
    values.set(key, JSON.stringify({ ...input, visitDay: 'not-a-day' }))
    expect(readPendingWorkerVisitCompletion(key)).toBeNull()
    values.set(key, JSON.stringify({ ...input, tenantId: 'other' }))
    expect(listPendingWorkerVisitCompletions('worker', 'company')).toEqual([])
    values.set(key, '{broken')
    expect(readPendingWorkerVisitCompletion(key)).toBeNull()
  })
})
