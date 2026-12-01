import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { onboardingOffer } from '../domain/offer'
import { clearConfirmedOnboardingDraft, onboardingDraftKey } from './onboarding-draft-storage'
import { loadOnboardingDraft, saveOnboardingDraft } from './onboarding-selection-draft'

const key = onboardingDraftKey('company-a', 'owner-a')
const otherCompany = onboardingDraftKey('company-b', 'owner-a')
const otherUser = onboardingDraftKey('company-a', 'owner-b')

describe('onboarding selection draft', () => {
  const items = new Map<string, string>()
  beforeEach(() => {
    items.clear()
    vi.stubGlobal('localStorage', {
      getItem: (id: string) => items.get(id) ?? null,
      setItem: (id: string, value: string) => items.set(id, value),
      removeItem: (id: string) => items.delete(id),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('restores only the three choices for the matching company and user', () => {
    saveOnboardingDraft(key, ['ai', 'ai', 'workers'], '4', 'year')
    expect(loadOnboardingDraft(key)).toEqual({
      modules: ['workers', 'ai'],
      seats: 4,
      period: 'year',
    })
    expect(loadOnboardingDraft(otherCompany)).toBeNull()
    expect(loadOnboardingDraft(otherUser)).toBeNull()
    expect(JSON.parse(items.get(key) ?? '{}')).toEqual({
      modules: ['workers', 'ai'],
      seats: 4,
      period: 'year',
    })
  })

  it('recovers valid choices while discarding unknown fields or untrusted values', () => {
    items.set(key, '{"modules":["ai","mcp"],"seats":4000,"period":"biweekly","consent":true}')
    expect(loadOnboardingDraft(key)).toEqual({ modules: ['ai'], seats: 1, period: 'month' })
    items.set(key, '<not JSON>')
    expect(loadOnboardingDraft(key)).toBeNull()
  })

  it.each([201, 1000])('preserves %s selected seats and ignores 1001', (seats) => {
    saveOnboardingDraft(key, [], String(seats), 'year')
    expect(loadOnboardingDraft(key)?.seats).toBe(seats)
    saveOnboardingDraft(key, [], '1001', 'year')
    expect(loadOnboardingDraft(key)?.seats).toBe(seats)
  })

  it('does not overwrite the last valid seat count with a partial input', () => {
    saveOnboardingDraft(key, [], '4', 'month')
    saveOnboardingDraft(key, ['ai'], '', 'year')
    expect(loadOnboardingDraft(key)).toEqual({ modules: ['ai'], seats: 4, period: 'year' })
  })

  it('recalculates the price from the live catalogue instead of the saved choices', () => {
    saveOnboardingDraft(key, ['ai'], '3', 'year')
    const draft = loadOnboardingDraft(key)
    if (!draft) throw new Error('The selection was not restored')
    const catalog = [
      {
        plan: 'standard' as const,
        seats: 1,
        monthly_cents: 5000,
        yearly_cents: 50000,
        seat_monthly_cents: 900,
        vat_percent: 21,
      },
    ]
    const modules = [{ code: 'ai' as const, monthly_cents: 300, yearly_cents: 3600 }]
    expect(
      onboardingOffer(catalog, modules, draft.modules, draft.seats, draft.period)?.terms,
    ).toMatchObject({ seats: 3, period: 'year', net_cents: 75200 })
  })

  it('keeps pending or failed choices and clears only the confirmed company and user', () => {
    saveOnboardingDraft(key, ['ai'], '3', 'year')
    saveOnboardingDraft(otherCompany, ['workers'], '2', 'month')
    for (const stage of ['pending', 'selection', 'billing_issue', undefined]) {
      clearConfirmedOnboardingDraft(key, stage)
      expect(loadOnboardingDraft(key)?.seats).toBe(3)
    }
    clearConfirmedOnboardingDraft(key, 'booking')
    expect(loadOnboardingDraft(key)).toBeNull()
    expect(loadOnboardingDraft(otherCompany)?.seats).toBe(2)
    clearConfirmedOnboardingDraft(otherCompany, 'complete')
    expect(loadOnboardingDraft(otherCompany)).toBeNull()
  })

  it('allows normal onboarding if storage is blocked', () => {
    const denied = () => {
      throw new Error('storage denied')
    }
    vi.stubGlobal('localStorage', { getItem: denied, setItem: denied, removeItem: denied })
    expect(loadOnboardingDraft(key)).toBeNull()
    expect(() => saveOnboardingDraft(key, ['ai'], '3', 'year')).not.toThrow()
    expect(() => clearConfirmedOnboardingDraft(key, 'complete')).not.toThrow()
  })
})
