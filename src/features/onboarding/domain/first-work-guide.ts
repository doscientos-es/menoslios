export const firstWorkStepIds = ['estimate', 'clients', 'team', 'visit'] as const

export type FirstWorkStepId = (typeof firstWorkStepIds)[number]

export type FirstWorkGuideProgress = {
  version: 1
  dismissed: boolean
  completedSteps: FirstWorkStepId[]
}

export type GuideStorage = Pick<Storage, 'getItem' | 'setItem'>

export const emptyFirstWorkGuideProgress = (): FirstWorkGuideProgress => ({
  version: 1,
  dismissed: false,
  completedSteps: [],
})

export function firstWorkGuideKey(tenantId: string, userId: string): string {
  return `menos-lios:first-work-guide:v1:${encodeURIComponent(tenantId)}:${encodeURIComponent(userId)}`
}

export function readFirstWorkGuideProgress(
  storage: GuideStorage | undefined,
  key: string,
): FirstWorkGuideProgress {
  if (!storage) return emptyFirstWorkGuideProgress()
  try {
    const value: unknown = JSON.parse(storage.getItem(key) ?? 'null')
    if (!value || typeof value !== 'object') return emptyFirstWorkGuideProgress()
    const saved = value as Record<string, unknown>
    const completedSteps = saved.completedSteps
    return {
      version: 1,
      dismissed: saved.dismissed === true,
      completedSteps: Array.isArray(completedSteps)
        ? firstWorkStepIds.filter((id) => completedSteps.includes(id))
        : [],
    }
  } catch {
    return emptyFirstWorkGuideProgress()
  }
}

export function writeFirstWorkGuideProgress(
  storage: GuideStorage | undefined,
  key: string,
  progress: FirstWorkGuideProgress,
): void {
  try {
    storage?.setItem(key, JSON.stringify(progress))
  } catch {
    // Storage may be unavailable or full; the guide remains usable for this session.
  }
}
