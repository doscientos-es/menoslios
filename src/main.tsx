import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { AppRuntime } from '@/app/pwa/app-runtime'
import { queryClient, router } from '@/app/router'
import { sessionQuery } from '@/features/auth/application/auth-actions'
import { clearVisitReportLocalDrafts } from '@/features/visits/application/visit-report-local-draft'
import { purgeWorkerOfflinePackForSession } from '@/features/visits/application/worker-offline-pack'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { resetStore, setRepository, type TenantRepository } from '@/shared/store/store'

import './styles.css'

// Keeps the cached session in sync (sign-out in another tab, token refresh, password change).
const supabase = createBrowserSupabaseClient()
// Only the office uses the legacy business store. Its adapter is not needed
// for login, platform administration or the technician's dedicated queries.
let officeRepository: Promise<TenantRepository> | undefined
const loadOfficeRepository = () =>
  (officeRepository ??= import('@/shared/store/supabase-repository').then((module) =>
    module.createSupabaseRepository(supabase),
  ))
setRepository({
  load: async () => (await loadOfficeRepository()).load(),
  save: async (previous, next) => (await loadOfficeRepository()).save(previous, next),
})
let activeUserId: string | undefined
supabase.auth.onAuthStateChange((event, session) => {
  const nextUserId = session?.user.id
  const replacedAccount = Boolean(activeUserId && nextUserId && activeUserId !== nextUserId)
  activeUserId = nextUserId
  purgeWorkerOfflinePackForSession(session)
  if (event === 'INITIAL_SESSION') return
  // Deferred: awaiting Supabase calls inside this callback can deadlock the auth client.
  setTimeout(() => {
    if (event === 'SIGNED_OUT' || replacedAccount) {
      clearVisitReportLocalDrafts()
      queryClient.clear()
      resetStore()
    } else void queryClient.invalidateQueries({ queryKey: sessionQuery.queryKey })
    void router.invalidate()
  }, 0)
})

const rootElement = document.getElementById('root')

if (!rootElement) throw new Error('No se ha encontrado el elemento raíz de la aplicación.')

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AppRuntime />
    </QueryClientProvider>
  </StrictMode>,
)
