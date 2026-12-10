import { describe, expect, it } from 'vitest'

import { createActionLock } from './use-action-lock'

describe('createActionLock', () => {
  it('rejects repeated activation before React can render a pending state', () => {
    const lock = createActionLock()

    expect(lock.acquire()).toBe(true)
    expect(lock.acquire()).toBe(false)
    expect(lock.acquire()).toBe(false)
    lock.release()
    expect(lock.acquire()).toBe(true)
  })

  it('keeps independent forms isolated', () => {
    const first = createActionLock()
    const second = createActionLock()
    expect(first.acquire()).toBe(true)
    expect(second.acquire()).toBe(true)
  })
})
