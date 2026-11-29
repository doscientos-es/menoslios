import { describe, expect, it } from 'vitest'

import { repeatVisitDraft, repeatVisitTarget } from './repeat-visit'

const details = {
  client_id: 'client',
  location_id: 'centre',
  contract_id: null,
  contract_rule_id: null,
  contract_occurrence_on: null,
  work_order_id: null,
  asset_id: null,
}
const repeatTarget = { clientId: 'client', locationId: 'centre' }
const now = new Date('2026-11-13T00:30:00Z')
const visit = {
  title: ' Comprueba el cuadro ',
  status: 'completed',
  scheduled_start_at: '2026-11-13T10:00:00Z',
  scheduled_end_at: '2026-11-13T11:30:00Z',
  timezone: 'Europe/Madrid',
  repeatTarget,
  notes: 'Only for the previous visit',
  assigned_user_id: 'another-technician',
  priority: 'urgent',
  photos: ['private-photo'],
}

describe('repeat a standalone visit as an editable draft', () => {
  it('only accepts explicit standalone relationships, including locations that were optional', () => {
    expect(repeatVisitTarget(details)).toEqual(repeatTarget)
    expect(repeatVisitTarget({ ...details, location_id: null })).toEqual({
      clientId: 'client',
      locationId: null,
    })
    for (const key of [
      'contract_id',
      'contract_rule_id',
      'contract_occurrence_on',
      'work_order_id',
      'asset_id',
    ]) {
      expect(repeatVisitTarget({ ...details, [key]: 'source' })).toBeNull()
      expect(repeatVisitTarget({ ...details, [key]: undefined })).toBeNull()
    }
    const { location_id: _location, ...missingLocation } = details
    expect(repeatVisitTarget(missingLocation)).toBeNull()
    expect(repeatVisitTarget()).toBeNull()
  })

  it('includes only client, centre, title and measured scheduled duration', () => {
    expect(repeatVisitDraft(visit, now)).toEqual({
      ...repeatTarget,
      title: 'Comprueba el cuadro',
      durationMinutes: 90,
    })
    expect(repeatVisitDraft({ ...visit, status: 'in_progress' }, now)).not.toBeNull()
    expect(repeatVisitDraft({ ...visit, status: 'scheduled' }, now)).not.toBeNull()
  })

  it('excludes future days in the visit zone and canceled, skipped or unavailable visits', () => {
    expect(repeatVisitDraft({ ...visit, timezone: 'Atlantic/Canary' }, now)).not.toBeNull()
    expect(repeatVisitDraft({ ...visit, timezone: 'Pacific/Honolulu' }, now)).toBeNull()
    expect(repeatVisitDraft({ ...visit, timezone: 'Invalid' }, now)).toBeNull()
    expect(repeatVisitDraft({ ...visit, status: 'skipped' }, now)).toBeNull()
    expect(repeatVisitDraft({ ...visit, status: 'canceled' }, now)).toBeNull()
    const { repeatTarget: _target, ...missingTarget } = visit
    expect(repeatVisitDraft(missingTarget, now)).toBeNull()
    expect(
      repeatVisitDraft({ ...visit, scheduled_end_at: visit.scheduled_start_at }, now),
    ).toBeNull()
  })
})
