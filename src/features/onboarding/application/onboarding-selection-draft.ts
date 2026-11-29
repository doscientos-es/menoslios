import { MAX_SCALE_PLAN_MEMBERS, type Interval } from '@/features/billing'

import { offerModules, type OfferModule } from '../domain/offer'

type SelectionDraft = {
  modules: OfferModule[]
  seats: number
  period: Interval
}

export function onboardingDraftKey(tenantId: string, userId: string) {
  return `menoslios:onboarding-selection:v1:${encodeURIComponent(tenantId)}:${encodeURIComponent(userId)}`
}

function normalize(value: Record<string, unknown>): SelectionDraft {
  const seats = value.seats
  const selected = Array.isArray(value.modules) ? (value.modules as unknown[]) : []
  return {
    modules: offerModules.filter((module) => selected.includes(module)),
    seats:
      typeof seats === 'number' &&
      Number.isInteger(seats) &&
      seats >= 1 &&
      seats <= MAX_SCALE_PLAN_MEMBERS
        ? seats
        : 1,
    period: value.period === 'year' ? 'year' : 'month',
  }
}

export function loadOnboardingDraft(key: string): SelectionDraft | null {
  try {
    const raw = globalThis.localStorage?.getItem(key)
    if (!raw) return null
    const value: unknown = JSON.parse(raw)
    return value && typeof value === 'object' && !Array.isArray(value)
      ? normalize(value as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

export function saveOnboardingDraft(
  key: string,
  selected: readonly OfferModule[],
  seatsInput: string,
  period: Interval,
): void {
  try {
    const seats = /^\d+$/.test(seatsInput) ? Number(seatsInput) : 0
    const seatsValid = Number.isSafeInteger(seats) && seats >= 1 && seats <= MAX_SCALE_PLAN_MEMBERS
    const draft = normalize({
      modules: selected,
      seats: seatsValid ? seats : (loadOnboardingDraft(key)?.seats ?? 1),
      period,
    })
    if (draft.seats === 1 && !draft.modules.length && draft.period === 'month') {
      clearOnboardingDraft(key)
    } else {
      globalThis.localStorage?.setItem(key, JSON.stringify(draft))
    }
  } catch {
    // The onboarding remains usable if device storage is unavailable.
  }
}

export function clearOnboardingDraft(key: string): void {
  try {
    globalThis.localStorage?.removeItem(key)
  } catch {
    // Storage may be disabled.
  }
}

export function clearConfirmedOnboardingDraft(key: string, stage: string | undefined): void {
  if (stage === 'booking' || stage === 'complete') clearOnboardingDraft(key)
}
