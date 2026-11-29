import { describe, expect, it } from 'vitest'

import { workerReportDeliveryState } from './worker-report-delivery'

describe('worker pending report delivery state', () => {
  it('waits for connectivity before offering a retry for a transient failure', () => {
    expect(workerReportDeliveryState('retry', false)).toBe('offline')
    expect(workerReportDeliveryState('retry', true)).toBe('retry')
  })

  it('keeps definitive problems visible offline and never treats a closed visit as sendable', () => {
    expect(workerReportDeliveryState('review', false)).toBe('review')
    expect(workerReportDeliveryState(undefined, true, true)).toBe('review')
  })

  it('does not label a pending report as retryable before a failed attempt', () => {
    expect(workerReportDeliveryState(undefined, true)).toBe('ready')
    expect(workerReportDeliveryState(undefined, false)).toBe('offline')
  })
})
