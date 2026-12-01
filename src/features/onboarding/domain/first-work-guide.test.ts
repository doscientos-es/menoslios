import { describe, expect, it } from 'vitest'

import {
  emptyFirstWorkGuideProgress,
  firstWorkGuideKey,
  readFirstWorkGuideProgress,
  writeFirstWorkGuideProgress,
} from './first-work-guide'

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  }
}

describe('first work guide progress', () => {
  it('scopes saved progress to both company and user', () => {
    expect(firstWorkGuideKey('company/a', 'user 1')).not.toBe(
      firstWorkGuideKey('company/a', 'user 2'),
    )
    expect(firstWorkGuideKey('company/a', 'user 1')).toContain('company%2Fa')
  })

  it('round-trips dismissal and only recognized completed steps', () => {
    const storage = memoryStorage()
    const key = firstWorkGuideKey('company', 'user')
    writeFirstWorkGuideProgress(storage, key, {
      version: 1,
      dismissed: true,
      completedSteps: ['clients'],
    })
    storage.setItem(
      key,
      JSON.stringify({ version: 1, dismissed: true, completedSteps: ['clients', 'other'] }),
    )
    expect(readFirstWorkGuideProgress(storage, key)).toEqual({
      version: 1,
      dismissed: true,
      completedSteps: ['clients'],
    })
  })

  it('returns clean progress for missing, malformed or unavailable storage', () => {
    const expected = emptyFirstWorkGuideProgress()
    expect(readFirstWorkGuideProgress(undefined, 'key')).toEqual(expected)
    expect(readFirstWorkGuideProgress(memoryStorage({ key: '{' }), 'key')).toEqual(expected)
    expect(
      readFirstWorkGuideProgress(
        {
          getItem: () => {
            throw new Error('blocked')
          },
          setItem: () => undefined,
        },
        'key',
      ),
    ).toEqual(expected)
  })
})
