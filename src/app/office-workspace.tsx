import { Toaster } from '@doscientos/ui'
import { Outlet } from '@tanstack/react-router'

import { AppFrame } from './app-frame'

export default function OfficeWorkspace() {
  return (
    <AppFrame>
      <Outlet />
      <Toaster />
    </AppFrame>
  )
}
