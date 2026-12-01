import { describe, expect, it } from 'vitest'

import { confirmedUnassigned, planningAssignment, verifiedVisitOverlaps } from './planning-warnings'

const slot = {
  status: 'scheduled',
  scheduled_start_at: '2026-11-13T08:00:00Z',
  scheduled_end_at: '2026-11-13T11:00:00+01:00',
  assigned_user_id: 'person-1',
  work_team_id: 'same-team',
}

describe('planning warnings', () => {
  it('matches positive intersections by verified person, including contained visits with mixed offsets', () => {
    const contained = {
      ...slot,
      id: 'inside',
      scheduled_start_at: '2026-11-13T10:30:00+01:00',
      scheduled_end_at: '2026-11-13T09:50:00Z',
    }
    const early = {
      ...slot,
      id: 'earlier',
      scheduled_start_at: '2026-11-13T08:10:00Z',
      scheduled_end_at: '2026-11-13T08:30:00Z',
    }
    const full = { ...slot, id: 'full' }
    const pairs = verifiedVisitOverlaps([contained, early, full, full])
    expect(pairs.get(full.id)?.id).toBe('earlier')
    expect(pairs.get(early.id)?.id).toBe('full')
    expect(pairs.get(contained.id)?.id).toBe('full')
  })

  it('never flags adjacent slots, closed visits, missing persons or team-only matches', () => {
    expect(
      verifiedVisitOverlaps([
        { ...slot, id: 'active' },
        {
          ...slot,
          id: 'touch',
          scheduled_start_at: '2026-11-13T10:00:00Z',
          scheduled_end_at: '2026-11-13T12:00:00Z',
        },
        { ...slot, id: 'canceled', status: 'canceled' },
        { ...slot, id: 'completed', status: 'completed' },
        { ...slot, id: 'other-tech', assigned_user_id: 'person-2' },
        { ...slot, id: 'team', assigned_user_id: null },
        { ...slot, id: 'unknown', assigned_user_id: undefined },
        { ...slot, id: 'invalid', scheduled_start_at: 'unknown' },
      ]).size,
    ).toBe(0)
  })

  it('does not treat absent enrichment as an unassigned visit', () => {
    expect(
      confirmedUnassigned({
        ...slot,
        id: 'missing',
        assigned_user_id: null,
        work_team_id: undefined,
      }),
    ).toBe(false)
    expect(
      planningAssignment({
        ...slot,
        id: 'missing',
        assigned_user_id: null,
        work_team_id: undefined,
      }),
    ).toBe('Asignación sin verificar')
    expect(
      confirmedUnassigned({ ...slot, id: 'known', assigned_user_id: null, work_team_id: null }),
    ).toBe(true)
    expect(planningAssignment({ ...slot, id: 'assigned' })).toBe('Asignación registrada')
  })
})
