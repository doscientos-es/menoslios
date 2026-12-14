import { describe, expect, it } from 'vitest'

import type { Estimate } from '@/shared/domain/types'

import {
  clearDraftRecovery,
  draftHasContent,
  draftRecoveryKey,
  draftRecoveryMaxAgeMs,
  readDraftRecovery,
  writeDraftRecovery,
} from './estimate-draft-recovery'

const draft = {
  id: 'd1',
  tenantId: 't1',
  status: 'draft',
  title: 'Reparación',
  clauses: '',
  lines: [{ id: 'l1' }],
} as unknown as Estimate

function memory() {
  const data = new Map<string, string>()
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  }
}

describe('recuperación de borrador de presupuesto', () => {
  const key = draftRecoveryKey('t1', 'u1')

  it('restores what was written for the same company', () => {
    const storage = memory()
    expect(writeDraftRecovery(storage, key, draft, 1000)).toBe(true)
    expect(readDraftRecovery(storage, key, 't1', 2000)?.draft.id).toBe('d1')
  })

  it('ignores another company, an expired copy and corrupt data', () => {
    const storage = memory()
    writeDraftRecovery(storage, key, draft, 0)
    expect(readDraftRecovery(storage, key, 'other', 1)).toBeNull()
    expect(readDraftRecovery(storage, key, 't1', draftRecoveryMaxAgeMs + 1)).toBeNull()
    storage.setItem(key, '{no json')
    expect(readDraftRecovery(storage, key, 't1')).toBeNull()
  })

  it('clears the copy and survives unavailable storage', () => {
    const storage = memory()
    writeDraftRecovery(storage, key, draft)
    clearDraftRecovery(storage, key)
    expect(readDraftRecovery(storage, key, 't1')).toBeNull()
    expect(writeDraftRecovery(undefined, key, draft)).toBe(false)
    const full = {
      ...storage,
      setItem: () => {
        throw new Error('quota')
      },
    }
    expect(writeDraftRecovery(full, key, draft)).toBe(false)
  })

  it('offers a copy only when something was typed', () => {
    expect(draftHasContent(draft)).toBe(true)
    expect(draftHasContent({ ...draft, lines: [], title: ' ' })).toBe(false)
  })
})
