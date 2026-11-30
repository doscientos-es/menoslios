import { RouterProvider, useRouterState } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { WorkerOfflineStart } from '@/features/visits/ui/worker-offline-start'
import { browserOnline, useBrowserOnline } from '@/shared/lib/use-browser-online'
import { PageLoading } from '@/shared/ui/page-states'

import { router } from '../router'
import { PwaRuntime } from './pwa-runtime'

export function AppRuntime() {
  const online = useBrowserOnline()
  const [hasUnpersistedNote, setHasUnpersistedNote] = useState(false)
  const [standaloneAtStart, setStandaloneAtStart] = useState(
    () =>
      !browserOnline() && ['/', '/mi-jornada', '/mi-jornada/'].includes(window.location.pathname),
  )
  useEffect(() => {
    if (!standaloneAtStart || !online || hasUnpersistedNote) return
    const ready = window.setTimeout(() => {
      if (!browserOnline()) return
      // Re-run the online loaders even if an auth listener already tried
      // invalidating the router while the device had no connectivity.
      setStandaloneAtStart(false)
      void router.invalidate()
    }, 0)
    return () => window.clearTimeout(ready)
  }, [hasUnpersistedNote, online, standaloneAtStart])
  // A later outage on this document stays in the normal in-memory app (DEV-61).
  const standalone = standaloneAtStart && (!online || hasUnpersistedNote)
  return (
    <>
      <PwaRuntime suppressOfflineNotice={standalone} />
      {standalone ? (
        <WorkerOfflineStart
          connectionRecovered={online}
          hasUnpersistedNote={hasUnpersistedNote}
          onUnpersistedNote={setHasUnpersistedNote}
        />
      ) : (
        <OnlineRouter />
      )}
    </>
  )
}

// Before the first match there is no authorised workspace to preserve.
function OnlineRouter() {
  const booting = useRouterState({ router, select: (state) => state.matches.length === 0 })
  return (
    <>
      {booting ? <PageLoading layout="workspace" /> : null}
      <RouterProvider router={router} />
    </>
  )
}
