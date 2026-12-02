import { useEffect, useState } from 'react'

export const slowWaitMs = 10_000

/**
 * True once the same wait has lasted longer than `afterMs`. Any change of `progressKey` (a new
 * step) counts as progress and starts the count again; when `active` ends the wait is over.
 */
export function useSlowWait(active: boolean, progressKey: string, afterMs = slowWaitMs) {
  const [slowKey, setSlowKey] = useState<string | null>(null)

  useEffect(() => {
    if (!active) return
    const timer = setTimeout(() => setSlowKey(progressKey), afterMs)
    return () => clearTimeout(timer)
  }, [active, progressKey, afterMs])

  return active && slowKey === progressKey
}
