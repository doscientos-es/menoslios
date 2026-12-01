const buildPattern = /^[a-f0-9]{16}$/
const recoveryKey = 'menoslios:asset-recovery:'

type Recovery = {
  build: string | null | undefined
  signal: AbortSignal
  canReload: () => boolean
  loadLatest: (signal: AbortSignal) => Promise<unknown>
  claim: (key: string) => boolean
  reload: () => void
}

/** Inconclusive/error/offline checks must leave the page's normal recovery available. */
export async function tryPageUpdate({
  build,
  signal,
  canReload,
  loadLatest,
  claim,
  reload,
}: Recovery): Promise<boolean> {
  if (!build || !buildPattern.test(build) || signal.aborted) return false
  try {
    if (!canReload()) return false
    const latest = await loadLatest(signal)
    if (
      signal.aborted ||
      typeof latest !== 'string' ||
      !buildPattern.test(latest) ||
      latest === build ||
      !canReload() ||
      !claim(recoveryKey + build)
    )
      return false
    reload()
    return true
  } catch {
    return false
  }
}
