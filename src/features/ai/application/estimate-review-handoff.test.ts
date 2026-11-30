import { afterEach, describe, expect, it, vi } from 'vitest'

import { clearEstimateHandoff, getEstimateHandoff } from '@/shared/lib/estimate-handoff-storage'

import {
  persistEstimateReviews,
  readEstimateReviews,
  type EstimateReview,
} from './estimate-review-handoff'

const scope = 'tenant-a:user-a'
const now = 1_000_000_000
const draft: EstimateReview = {
  draftId: '1bfd77f8-5a12-4e09-b505-7137d80cc8d0',
  toolCallId: 'tool-1',
  proposal: {
    title: 'Cambiar un grifo',
    clientId: null,
    suggestion: { message: 'Propuesta', lines: [] },
  },
  saved: false,
  source: 'editor',
  stagedAt: now,
}

function useSessionStorage() {
  const values = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  })
}

afterEach(() => vi.unstubAllGlobals())

describe('estimate proposal handoff', () => {
  it('restores a pending proposal after remounting in the same workspace', () => {
    useSessionStorage()
    const inChat = new Map([['message:tool-1', draft]])
    persistEstimateReviews(scope, inChat, now)
    const inEditor = readEstimateReviews(scope, getEstimateHandoff(), now + 500)
    expect(inEditor.get('message:tool-1')).toEqual(draft)
  })

  it('does not expose the pending proposal to another company or user, or after expiry', () => {
    useSessionStorage()
    persistEstimateReviews(scope, new Map([['message:tool-1', draft]]), now)
    const snapshot = getEstimateHandoff()
    expect(readEstimateReviews('tenant-b:user-a', snapshot, now).size).toBe(0)
    expect(readEstimateReviews('tenant-a:user-b', snapshot, now).size).toBe(0)
    expect(readEstimateReviews(scope, snapshot, now + 30 * 60 * 1000).size).toBe(0)
  })

  it('removes proposal contents on save or sign-out and ignores invalid storage', () => {
    useSessionStorage()
    persistEstimateReviews(scope, new Map([['m:t', { ...draft, saved: true }]]), now)
    expect(getEstimateHandoff()).toBeNull()
    persistEstimateReviews(scope, new Map([['m:t', draft]]), now)
    clearEstimateHandoff()
    expect(getEstimateHandoff()).toBeNull()
    expect(readEstimateReviews(scope, 'invalid', now).size).toBe(0)
  })
})
