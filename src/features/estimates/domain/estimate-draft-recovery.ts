import type { Estimate } from '@/shared/domain/types'

/** A local copy is not a saved estimate: it never gets a number and expires on its own. */
export const draftRecoveryMaxAgeMs = 7 * 24 * 60 * 60 * 1000

export type DraftRecovery = { version: 1; savedAt: number; draft: Estimate }
export type RecoveryStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function draftRecoveryKey(tenantId: string, userId: string): string {
  return `menos-lios:estimate-draft-recovery:v1:${encodeURIComponent(tenantId)}:${encodeURIComponent(userId)}`
}

export function writeDraftRecovery(
  storage: RecoveryStorage | undefined,
  key: string,
  draft: Estimate,
  now = Date.now(),
): boolean {
  try {
    if (!storage) return false
    storage.setItem(key, JSON.stringify({ version: 1, savedAt: now, draft }))
    return true
  } catch {
    return false
  }
}

export function readDraftRecovery(
  storage: RecoveryStorage | undefined,
  key: string,
  tenantId: string,
  now = Date.now(),
): DraftRecovery | null {
  try {
    const value: unknown = JSON.parse(storage?.getItem(key) ?? 'null')
    if (!value || typeof value !== 'object') return null
    const saved = value as Partial<DraftRecovery>
    const draft = saved.draft
    if (
      saved.version !== 1 ||
      typeof saved.savedAt !== 'number' ||
      now - saved.savedAt > draftRecoveryMaxAgeMs ||
      !draft ||
      draft.tenantId !== tenantId ||
      draft.status !== 'draft' ||
      typeof draft.id !== 'string' ||
      !Array.isArray(draft.lines)
    )
      return null
    return { version: 1, savedAt: saved.savedAt, draft }
  } catch {
    return null
  }
}

export function clearDraftRecovery(storage: RecoveryStorage | undefined, key: string): void {
  try {
    storage?.removeItem(key)
  } catch {
    // Nothing to clear if storage is unavailable.
  }
}

/** Worth offering only if the person typed something beyond the initial skeleton. */
export function draftHasContent(draft: Estimate): boolean {
  return draft.lines.length > 0 || draft.clauses.trim() !== '' || draft.title.trim() !== ''
}
