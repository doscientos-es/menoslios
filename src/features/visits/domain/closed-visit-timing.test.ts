import { describe, expect, it } from 'vitest'

import {
  closedVisitDurations,
  formatVisitDuration,
  type ClosedVisitTiming,
} from './closed-visit-timing'

const sample = {
  scheduled_start_at: '2026-11-24T08:00:00+00:00',
  scheduled_end_at: '2026-11-24T09:30:00+00:00',
  actual_start_at: '2026-11-24T08:40:00.123456+00:00',
  actual_end_at: '2026-11-24T09:25:00.123456+00:00',
}
const closed = '2026-11-24T09:25:00.123456+00:00'

describe('closed visit elapsed durations', () => {
  it('uses scheduled and recorded intervals without requiring the visit to start on time', () => {
    expect(closedVisitDurations(sample, closed)).toEqual({
      planned: 90 * 60_000,
      actual: 45 * 60_000,
    })
    expect(formatVisitDuration(90 * 60_000)).toBe('1 h 30 min')
    expect(formatVisitDuration(60 * 60_000)).toBe('1 h')
    expect(formatVisitDuration(45 * 60_000)).toBe('45 min')
    expect(formatVisitDuration(12_000)).toBe('< 1 min')
  })

  it('uses offset-aware elapsed time across the repeated hour at the end of daylight saving', () => {
    expect(
      closedVisitDurations(
        {
          scheduled_start_at: '2026-10-25T02:30:00+02:00',
          scheduled_end_at: '2026-10-25T02:30:00+01:00',
          actual_start_at: '2026-10-25T02:15:00+02:00',
          actual_end_at: '2026-10-25T02:45:00+01:00',
        },
        '2026-10-25T03:00:00+01:00',
      ),
    ).toEqual({ planned: 60 * 60_000, actual: 90 * 60_000 })
  })

  it.each<Partial<ClosedVisitTiming>>([
    { actual_start_at: null },
    { scheduled_end_at: undefined },
    { actual_end_at: sample.actual_start_at },
    { actual_end_at: '2026-11-24T07:50:00Z' },
    { actual_start_at: '2026-11-23T07:00:00Z' },
    { scheduled_end_at: '2026-11-24T22:00:00Z' },
    { actual_end_at: '2026-11-24T09:26:00Z' },
    { actual_start_at: '2026-02-31T08:00:00Z' },
    { actual_end_at: '2026-11-24T09:25:00' },
    { actual_end_at: '2026-11-24T09:25:00+14:15' },
  ])('returns unknown, not zero, for incomplete or unsuitable times: %o', (patch) => {
    expect(closedVisitDurations({ ...sample, ...patch }, closed)).toBeNull()
  })

  it('requires a valid closure timestamp and accepts a positive duration under a minute', () => {
    expect(closedVisitDurations(sample, null)).toBeNull()
    expect(closedVisitDurations(sample, '2026-11-24T09:25:00.123456')).toBeNull()
    expect(
      closedVisitDurations({ ...sample, actual_start_at: '2026-11-24T09:24:59Z' }, closed)?.actual,
    ).toBe(1_123)
  })
})
