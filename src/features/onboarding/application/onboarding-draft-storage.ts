export function onboardingDraftKey(tenantId: string, userId: string) {
  return `menoslios:onboarding-selection:v1:${encodeURIComponent(tenantId)}:${encodeURIComponent(userId)}`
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
