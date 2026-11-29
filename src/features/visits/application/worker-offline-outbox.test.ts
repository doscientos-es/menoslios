import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type * as QueuedReports from './send-queued-visit-report'
import {
  readVisitReportLocalDraft,
  visitReportDraftKey,
  writeVisitReportLocalDraft,
} from './visit-report-local-draft'
import { OfflineAssignmentChanged } from './worker-offline-day'
import { flushAutomaticWorkerReports } from './worker-offline-outbox'

const date = '2026-11-29'
const mock = vi.hoisted(() => ({ send: vi.fn(), pack: vi.fn(), notify: vi.fn() }))

vi.mock('./send-queued-visit-report', async (load) => ({
  ...(await load<typeof QueuedReports>()),
  sendQueuedVisitReport: mock.send,
}))
vi.mock('./worker-offline-pack', () => ({
  readWorkerOfflinePack: mock.pack,
  readWorkerOfflinePackForSdk: mock.pack,
  notifyWorkerReceipt: mock.notify,
}))

describe('foreground automatic outbox', () => {
  const store = new Map<string, string>()
  const key = visitReportDraftKey('user', 'company', 'visit')
  const draft = {
    baseRevision: 1,
    data: { notes: 'Local', checklist: [] },
    visitDay: date,
    operationId: 'stable',
    delivery: 'queued',
    automatic: true,
  } as const
  const pack = {
    userId: 'user',
    tenantId: 'company',
    visits: [{ id: 'visit' }],
    date,
    preparedAt: 42,
    notifyOnReceipt: true,
    autoSend: true,
  }
  const run = (overrides = {}) =>
    flushAutomaticWorkerReports({
      userId: 'user',
      tenantId: 'company',
      openReportId: null,
      active: () => true,
      ...overrides,
    })
  beforeEach(() => {
    vi.clearAllMocks()
    store.clear()
    vi.stubGlobal('localStorage', {
      getItem: (name: string) => store.get(name) ?? null,
      setItem: (name: string, value: string) => store.set(name, value),
      removeItem: (name: string) => store.delete(name),
    })
    mock.pack.mockReturnValue(pack)
    writeVisitReportLocalDraft(key, { ...draft, data: { ...draft.data, checklist: [] } })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('only clears and notifies for an exact confirmed command', async () => {
    mock.send.mockResolvedValue({ state: 'received', revision: 2, serverReport: null })
    expect(await run()).toEqual({ received: 1, needsReview: 0 })
    expect(mock.send).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user',
        tenantId: 'company',
        visitId: 'visit',
        day: date,
        draft: expect.objectContaining({ operationId: 'stable' }),
      }),
    )
    expect(readVisitReportLocalDraft(key)).toBeNull()
    expect(mock.notify).toHaveBeenCalledOnce()
    expect((await run()).received).toBe(0)
    expect(mock.send).toHaveBeenCalledOnce()
  })

  it('does not resend a conflict or notify without confirmation', async () => {
    mock.send.mockResolvedValue({ state: 'conflict', serverReport: null })
    expect(await run()).toEqual({ received: 0, needsReview: 1 })
    expect(readVisitReportLocalDraft(key)).toMatchObject({
      delivery: 'queued',
      operationId: 'stable',
      deliveryIssue: 'review',
    })
    expect(readVisitReportLocalDraft(key)?.automatic).toBeUndefined()
    await run()
    expect(mock.send).toHaveBeenCalledOnce()
    expect(mock.notify).not.toHaveBeenCalled()
  })

  it('leaves the exact draft on any transport/permission failure', async () => {
    mock.send.mockRejectedValue(new Error('pending'))
    expect(await run()).toEqual({ received: 0, needsReview: 1 })
    expect(readVisitReportLocalDraft(key)).toMatchObject({
      operationId: 'stable',
      baseRevision: 1,
      automatic: true,
      deliveryIssue: 'retry',
      data: { notes: 'Local' },
    })
    expect(mock.notify).not.toHaveBeenCalled()
    mock.send.mockResolvedValue({ state: 'received', revision: 2, serverReport: null })
    expect((await run()).received).toBe(1)
    expect(mock.send.mock.calls.map(([command]) => command.draft.operationId)).toEqual([
      'stable',
      'stable',
    ])
    expect(readVisitReportLocalDraft(key)).toBeNull()
  })

  it('stops automatic retries after a revoked assignment', async () => {
    mock.send.mockRejectedValue(new OfflineAssignmentChanged('Permiso revocado'))
    expect(await run()).toEqual({ received: 0, needsReview: 1 })
    expect(readVisitReportLocalDraft(key)).toMatchObject({
      operationId: 'stable',
      deliveryIssue: 'review',
    })
    expect(readVisitReportLocalDraft(key)?.automatic).toBeUndefined()
    await run()
    expect(mock.send).toHaveBeenCalledOnce()
  })

  it('ignores another scope, a hidden app, open editor and absent consent', async () => {
    await run({ openReportId: 'visit' })
    await run({ tenantId: 'another' })
    await run({ active: () => false })
    mock.pack.mockReturnValue({ ...pack, autoSend: false })
    await run()
    expect(mock.send).not.toHaveBeenCalled()
  })

  it('does not erase a newer operation or notify after local scope changes', async () => {
    mock.send.mockImplementation(async () => {
      writeVisitReportLocalDraft(key, {
        ...draft,
        operationId: 'newer',
        data: { ...draft.data, checklist: [] },
      })
      return { state: 'received', revision: 2, serverReport: null }
    })
    expect(await run()).toEqual({ received: 0, needsReview: 0 })
    expect(readVisitReportLocalDraft(key)?.operationId).toBe('newer')
    expect(mock.notify).not.toHaveBeenCalled()
  })
})
