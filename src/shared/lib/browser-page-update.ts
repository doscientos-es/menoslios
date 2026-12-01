import { tryPageUpdate } from './page-update-recovery'

export function browserBuildVersion() {
  return typeof document === 'undefined'
    ? null
    : document.querySelector<HTMLMetaElement>('meta[name="menoslios-build"]')?.content
}

export function tryBrowserPageUpdate(
  build: string | null | undefined,
  signal: AbortSignal,
  canReload: () => boolean,
  reload = () => window.location.reload(),
) {
  return tryPageUpdate({
    build,
    signal,
    canReload,
    loadLatest: async (abort) => {
      const response = await fetch('/build-version.json', {
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.any([abort, AbortSignal.timeout(1500)]),
      })
      if (!response.ok || !response.headers.get('content-type')?.includes('application/json'))
        return null
      const payload = (await response.json()) as { version?: unknown } | null
      return payload?.version
    },
    claim: (key) => {
      if (sessionStorage.getItem(key)) return false
      sessionStorage.setItem(key, '1')
      return true
    },
    reload,
  })
}
