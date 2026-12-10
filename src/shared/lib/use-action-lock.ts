import { useMemo, useRef } from 'react'

export function createActionLock(locked = { current: false }) {
  return {
    acquire() {
      if (locked.current) return false
      locked.current = true
      return true
    },
    release() {
      locked.current = false
    },
  }
}

/** Synchronous guard against duplicate actions before React commits the pending state. */
export function useActionLock() {
  const locked = useRef(false)
  return useMemo(() => createActionLock(locked), [])
}
