import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({ transition: vi.fn(), photos: vi.fn() }))
vi.mock('./visit-actions', () => ({ transitionServiceVisit: mock.transition }))
vi.mock('./visit-photo-queue', () => ({ countPendingVisitPhotos: mock.photos }))

import {
  fieldEntryQueueKey,
  writeFieldEntryQueue,
} from '@/features/field-entries/application/field-entry-queue'
import {
  visitIncidentQueueKey,
  writeVisitIncidentQueue,
} from '@/features/incidents/application/incident-queue'

import { visitReportDraftKey, writeVisitReportLocalDraft } from './visit-report-local-draft'
import { flushPendingWorkerVisitCompletions } from './worker-visit-completion-outbox'
import {
  listPendingWorkerVisitCompletions,
  savePendingWorkerVisitCompletion,
} from './worker-visit-completion-queue'

const scope = { userId: 'worker', tenantId: 'company' }
const input = {
  ...scope,
  visitId: 'visit',
  visitDay: '2026-11-29',
  expectedUpdatedAt: '2026-11-29T09:00:00Z',
  operationId: 'stable-operation',
}
const run = (overrides = {}) =>
  flushPendingWorkerVisitCompletions({
    ...scope,
    openReportId: null,
    active: () => true,
    ...overrides,
  })

describe('offline visit completion outbox', () => {
  const values = new Map<string, string>()
  beforeEach(() => {
    values.clear()
    vi.clearAllMocks()
    vi.stubGlobal('localStorage', {
      get length() {
        return values.size
      },
      key: (index: number) => [...values.keys()][index] ?? null,
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    })
    mock.photos.mockResolvedValue(new Map())
    mock.transition.mockResolvedValue(undefined)
    savePendingWorkerVisitCompletion(input)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('completes once with the persisted operation ID and expected version', async () => {
    expect(await run()).toEqual({ completed: 1, waiting: 0, needsReview: 0 })
    expect(mock.transition).toHaveBeenCalledExactlyOnceWith({
      tenantId: 'company',
      visitId: 'visit',
      expectedUpdatedAt: input.expectedUpdatedAt,
      nextStatus: 'completed',
      reason: '',
      operationId: input.operationId,
    })
    expect(listPendingWorkerVisitCompletions('worker', 'company')).toEqual([])
    await run()
    expect(mock.transition).toHaveBeenCalledOnce()
  })

  it.each(['photos', 'incident', 'activity', 'report', 'open editor'])(
    'waits while %s has not been resolved',
    async (pending) => {
      if (pending === 'photos') mock.photos.mockResolvedValue(new Map([['visit', 1]]))
      if (pending === 'incident')
        writeVisitIncidentQueue(visitIncidentQueueKey('worker', 'company', 'visit'), [
          { operationId: 'incident', title: 'Fuga', description: 'Acople', priority: 'normal' },
        ])
      if (pending === 'activity')
        writeFieldEntryQueue(fieldEntryQueueKey('worker', 'company', 'visit'), [
          {
            operationId: 'activity',
            kind: 'material',
            description: 'Filtro',
            quantity: 1,
            unit: 'ud',
            occurredAt: input.expectedUpdatedAt,
            supersedesId: null,
          },
        ])
      if (pending === 'report')
        writeVisitReportLocalDraft(visitReportDraftKey('worker', 'company', 'visit'), {
          baseRevision: 0,
          data: { notes: 'Pendiente', checklist: [] },
          operationId: 'report',
        })
      const result = await run({ openReportId: pending === 'open editor' ? 'visit' : null })
      expect(result).toMatchObject({ completed: 0, waiting: 1 })
      expect(mock.transition).not.toHaveBeenCalled()
      expect(listPendingWorkerVisitCompletions('worker', 'company')).toHaveLength(1)
    },
  )

  it('keeps the same command for retryable failures and pauses conflicts for review', async () => {
    mock.transition.mockRejectedValueOnce(new Error('Failed to fetch'))
    expect(await run()).toMatchObject({ waiting: 1 })
    expect(listPendingWorkerVisitCompletions('worker', 'company')[0]?.issue).toBe('retry')
    mock.transition.mockResolvedValueOnce(undefined)
    expect(await run()).toMatchObject({ completed: 1 })
    expect(mock.transition.mock.calls.map(([command]) => command.operationId)).toEqual([
      input.operationId,
      input.operationId,
    ])

    savePendingWorkerVisitCompletion({ ...input, operationId: 'conflicting-operation' })
    mock.transition.mockRejectedValueOnce(new Error('La visita cambió en otra sesión'))
    expect(await run()).toMatchObject({ needsReview: 1 })
    expect(listPendingWorkerVisitCompletions('worker', 'company')[0]?.issue).toBe('review')
    await run()
    expect(mock.transition).toHaveBeenCalledTimes(3)
  })
})
