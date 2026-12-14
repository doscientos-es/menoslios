import { Link, createFileRoute } from '@tanstack/react-router'

import { can, requirePermission, useSession } from '@/features/auth'
import { AgendaPage } from '@/features/visits'
import { validateWorkPlanningSearch } from '@/shared/domain/work-planning-search'
import { useTenantData } from '@/shared/store/store'
import { WorkspacePageHeading } from '@/shared/ui/workspace-page-chrome'

export const Route = createFileRoute('/calendario')({
  beforeLoad: requirePermission('calendar:global'),
  validateSearch: validateWorkPlanningSearch,
  component: GlobalCalendarRoute,
})

function GlobalCalendarRoute() {
  const session = useSession()
  const { tenant } = useTenantData()
  if (!can(session?.role, 'calendar:global') || session?.tenantId !== tenant.id || !session.userId)
    return null

  return (
    <div className="min-w-0 space-y-3">
      <WorkspacePageHeading
        title="Calendario"
        actions={
          <Link to="/trabajos" className="text-primary text-sm font-medium hover:underline">
            Gestionar trabajos y partes
          </Link>
        }
      />
      <AgendaPage key={session.userId + ':' + tenant.id} global />
    </div>
  )
}
