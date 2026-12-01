import { Toaster } from '@doscientos/ui'
import { Outlet } from '@tanstack/react-router'
import { Suspense } from 'react'

import { PageLoading } from '@/shared/ui/page-states'

import { AppFrame } from './app-frame'

export default function OfficeWorkspace() {
  return (
    <AppFrame>
      <Suspense fallback={<PageLoading />}>
        <Outlet />
      </Suspense>
      <Toaster />
    </AppFrame>
  )
}
