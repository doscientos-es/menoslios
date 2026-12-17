import { CalendarBlankIcon } from '@phosphor-icons/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { refreshWorkPlanningQueries, WorkPlanForm, workOrderQuery } from '@/features/work-orders'
import { ContentError, ContentLoading } from '@/shared/ui/content-states'
import { EmptyPanel } from '@/shared/ui/page-states'

import type { ProjectOverview } from '../application/project-actions'
import { projectPlanningScope } from '../domain/project-planning'

const dateLabel = new Intl.DateTimeFormat('es-ES', {
  dateStyle: 'medium',
  timeZone: 'Europe/Madrid',
})

export function ProjectPlanningPanel({
  project,
  canEdit,
}: {
  project: ProjectOverview
  canEdit: boolean
}) {
  const scope = projectPlanningScope(project)
  if (scope?.kind === 'work' && canEdit) {
    return (
      <ProjectWorkPlan
        tenantId={project.tenantId}
        estimateId={project.estimateId}
        workOrderId={scope.id}
      />
    )
  }
  if (!scope) {
    return (
      <EmptyPanel
        icon={<CalendarBlankIcon />}
        title="Aún no hay planificación"
        description="Vincula un trabajo o contrato al proyecto para gestionar sus fechas."
      />
    )
  }

  const start = scope.kind === 'work' ? project.plannedStartAt : project.contractStartsOn
  const end = scope.kind === 'work' ? project.plannedEndAt : project.contractEndsOn
  const formatDate = (value: string) =>
    dateLabel.format(new Date(value.length === 10 ? `${value}T12:00:00Z` : value))

  return (
    <section aria-label="Planificación del proyecto" className="space-y-1">
      <p className="text-muted-foreground text-sm">Fechas previstas</p>
      <p className="font-medium">
        {start ? formatDate(start) : end ? 'Hasta ' + formatDate(end) : 'Sin fecha prevista'}
        {start && end ? ' – ' + formatDate(end) : null}
      </p>
      {scope.kind === 'contract' ? (
        <p className="text-muted-foreground text-sm">Gestiona las fechas desde el contrato.</p>
      ) : null}
    </section>
  )
}

function ProjectWorkPlan({
  tenantId,
  estimateId,
  workOrderId,
}: {
  tenantId: string
  estimateId: string
  workOrderId: string
}) {
  const queryClient = useQueryClient()
  const work = useQuery(workOrderQuery(tenantId, workOrderId))

  if (work.isPending) return <ContentLoading label="Cargando planificación." layout="detail" />
  if (work.isError) {
    return (
      <ContentError title="No se pudo cargar la planificación" onRetry={() => work.refetch()} />
    )
  }

  return (
    <section aria-label="Planificación del proyecto" className="w-full max-w-5xl">
      <WorkPlanForm
        key={work.data.updated_at}
        tenantId={tenantId}
        order={work.data}
        onSaved={() => refreshWorkPlanningQueries(queryClient, tenantId, workOrderId, estimateId)}
      />
    </section>
  )
}
