import { useState } from 'react'

export function createActionLock() {
  let locked = false
  return {
    acquire() {
      if (locked) return false
      locked = true
      return true
    },
    release() {
      locked = false
    },
  }
}

/** Synchronous guard against duplicate actions before React commits the pending state. */
export function useActionLock() {
  const [lock] = useState(createActionLock)
  return lock
}
