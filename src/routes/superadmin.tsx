import { createFileRoute } from '@tanstack/react-router'

import { SuperadminPage } from '@/features/superadmin'
import { parsePlatformSearch } from '@/features/superadmin/domain/platform-navigation'

export const Route = createFileRoute('/superadmin')({
  validateSearch: parsePlatformSearch,
  component: PlatformRoute,
})

function PlatformRoute() {
  return <SuperadminPage search={Route.useSearch()} />
}
