import { Badge, Button, Card, CardContent, Input } from '@doscientos/ui'
import { FolderOpenIcon } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useMemo, useState } from 'react'

import { ProjectFinancialSummary, projectSummaryQuery } from '@/features/ledger/project-accounting'
import { loadWorkMemberOptions } from '@/features/work-orders/application/work-order-actions'
import { formatEuros } from '@/shared/domain/money'
import { statusVariant as statusVariantOf } from '@/shared/domain/status'
import { useTenantData } from '@/shared/store/store'
import { SelectField } from '@/shared/ui/form'
import { EmptyPanel } from '@/shared/ui/page-states'
import { WorkspacePageHeading } from '@/shared/ui/workspace-page-chrome'

import { projectsQuery, type ProjectOverview } from '../application/project-actions'
import { projectStatusPresentation } from '../domain/project-progress'

type ProjectState = 'active' | 'completed' | 'canceled' | 'all'
type ProjectType = 'work' | 'contract' | 'all'

function dateLabel(value: string | null) {
  if (!value) return null
  const date = new Date(`${value.slice(0, 10)}T12:00:00`)
  return new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' }).format(date)
}

function statusVariant(status: ProjectOverview['status']) {
  if (status === 'completed') return statusVariantOf('completed')
  if (status === 'canceled') return statusVariantOf('canceled')
  if (status === 'in_progress') return statusVariantOf('inProgress')
  if (status === 'planned') return statusVariantOf('scheduled')
  return statusVariantOf('pending')
}

function ProgressRing({ value }: { value: number }) {
  const progress = Math.min(100, Math.max(0, value))
  return (
    <div
      role="img"
      aria-label={`Avance del proyecto: ${progress.toLocaleString('es-ES')} %`}
      className="relative grid size-24 shrink-0 place-items-center rounded-full"
      style={{
        background: `conic-gradient(var(--primary) ${progress}%, var(--muted) ${progress}% 100%)`,
      }}
    >
      <div className="bg-card grid size-[4.5rem] place-items-center rounded-full">
        <span className="text-foreground text-xl font-semibold tabular-nums">
          {progress.toLocaleString('es-ES')}
          <span className="text-muted-foreground text-xs">%</span>
        </span>
      </div>
    </div>
  )
}

function ProjectCard({ tenantId, project }: { tenantId: string; project: ProjectOverview }) {
  const state = projectStatusPresentation(project)
  const [showFinancials, setShowFinancials] = useState(false)
  const financials = useQuery({
    ...projectSummaryQuery(tenantId, project.estimateId),
    enabled: showFinancials,
  })
  const start =
    project.destination === 'contract' ? project.contractStartsOn : project.plannedStartAt
  const end = project.destination === 'contract' ? project.contractEndsOn : project.plannedEndAt
  const isLate =
    !!end &&
    end.slice(0, 10) < new Date().toISOString().slice(0, 10) &&
    project.status !== 'completed' &&
    project.status !== 'canceled'
  const targetLink = project.workOrderId
    ? ({ to: '/trabajos/$workOrderId', params: { workOrderId: project.workOrderId } } as const)
    : project.contractId
      ? ({ to: '/contratos/$contractId', params: { contractId: project.contractId } } as const)
      : undefined

  return (
    <Card className="h-full overflow-hidden">
      <CardContent className="flex h-full flex-col p-0">
        <div className="flex items-start gap-4 p-4 sm:p-5">
          {project.destination === 'work' && project.progressPercent !== null ? (
            <ProgressRing value={project.progressPercent} />
          ) : (
            <div className="bg-primary/10 text-primary grid size-24 shrink-0 place-items-center rounded-full">
              <FolderOpenIcon aria-hidden="true" className="size-8" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="mb-2">
              <Badge variant={statusVariant(state.status)}>{state.label}</Badge>
            </div>
            <Link
              to="/proyectos/$estimateId"
              params={{ estimateId: project.estimateId }}
              className="focus-visible:ring-ring block rounded-md outline-none focus-visible:ring-2"
            >
              <h2 className="text-foreground text-xl leading-tight font-semibold break-words hover:underline">
                {project.title}
              </h2>
              <p className="text-muted-foreground mt-1 text-sm break-words">
                {project.estimateNumber} · {project.clientName}
              </p>
            </Link>
          </div>
        </div>

        <div className="border-border bg-muted/30 grid grid-cols-2 gap-3 border-y px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <p className="text-muted-foreground text-xs">Presupuesto</p>
            <p className="text-foreground mt-1 text-lg font-semibold tabular-nums">
              {formatEuros(project.acceptedNetCents)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-muted-foreground text-xs">Planificación</p>
            <p
              className={
                isLate ? 'text-destructive mt-1 text-sm font-semibold' : 'mt-1 text-sm font-medium'
              }
            >
              {isLate ? 'Retrasado · ' : ''}
              {start ? dateLabel(start) : 'Sin inicio'}
              {end ? ` – ${dateLabel(end)}` : ''}
            </p>
          </div>
        </div>

        <details
          className="px-4 sm:px-5"
          onToggle={(event) => setShowFinancials(event.currentTarget.open)}
        >
          <summary className="text-muted-foreground hover:text-foreground focus-visible:ring-ring min-h-11 cursor-pointer rounded-md py-3 text-sm font-medium focus-visible:ring-2 sm:min-h-9">
            Rentabilidad
          </summary>
          {showFinancials ? (
            <div className="pb-2">
              {financials.isPending ? (
                <output className="text-muted-foreground text-sm">Cargando rentabilidad…</output>
              ) : financials.isError ? (
                <p role="alert" className="text-warning text-sm">
                  Rentabilidad no disponible. Abre la ficha para consultar el detalle.
                </p>
              ) : (
                <ProjectFinancialSummary amounts={financials.data} />
              )}
            </div>
          ) : null}
        </details>

        <div className="border-border mt-auto flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 sm:px-5">
          <p className="text-muted-foreground text-sm">
            {project.workOrderId
              ? `Responsable ${project.responsibleUserId ? 'asignado' : 'pendiente de asignar'}`
              : project.contractId
                ? `Responsable ${project.contractResponsibleUserId ? 'asignado' : 'pendiente de asignar'}`
                : 'Sin responsable · Pendiente de planificación'}
          </p>
          {targetLink ? (
            <Link {...targetLink} className="text-primary text-sm font-medium underline">
              Abrir {project.workOrderId ? 'trabajo' : 'contrato'}
            </Link>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}

export function ProjectsPage() {
  const { tenant } = useTenantData()
  const search = useSearch({ from: '/proyectos/' })
  const navigate = useNavigate({ from: '/proyectos/' })
  const page = search.pagina ?? 0
  const state = (search.estado as ProjectState | undefined) ?? 'active'
  const type = (search.tipo as ProjectType | undefined) ?? 'all'
  const filters = useMemo(
    () => ({
      page,
      pageSize: 20,
      ...(search.q ? { query: search.q } : {}),
      state,
      type,
      ...(search.responsable ? { assigneeId: search.responsable } : {}),
    }),
    [page, search.q, search.responsable, state, type],
  )
  const projects = useQuery(projectsQuery(tenant.id, filters))
  const members = useQuery({
    queryKey: ['project-responsibles', tenant.id],
    queryFn: () => loadWorkMemberOptions(tenant.id),
  })
  const hasFilters = Boolean(search.q || type !== 'all' || search.responsable)
  const updateSearch = (next: Partial<typeof search>) =>
    void navigate({
      search: (previous) => ({ ...previous, ...next, pagina: next.pagina ?? 0 }),
    })

  return (
    <div className="min-w-0 space-y-4">
      <WorkspacePageHeading title="Proyectos" />

      <section
        aria-label="Filtros de proyectos"
        className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Input
          aria-label="Buscar proyecto"
          placeholder="Proyecto, cliente o presupuesto"
          value={search.q ?? ''}
          onChange={(event) => updateSearch({ q: event.target.value })}
          className="min-w-0"
        />
        <SelectField
          label="Estado del proyecto"
          hideLabel
          value={state}
          onChange={(value) => updateSearch({ estado: (value || 'active') as typeof state })}
          options={[
            { value: 'active', label: 'Activos y pendientes' },
            { value: 'completed', label: 'Finalizados' },
            { value: 'canceled', label: 'Cancelados' },
            { value: 'all', label: 'Todos los estados' },
          ]}
        />
        <SelectField
          label="Tipo de proyecto"
          hideLabel
          value={type}
          onChange={(value) => updateSearch({ tipo: (value || 'all') as typeof type })}
          options={[
            { value: 'all', label: 'Todos los tipos' },
            { value: 'work', label: 'Obras y trabajos' },
            { value: 'contract', label: 'Servicios recurrentes' },
          ]}
        />
        <SelectField
          label="Persona responsable"
          hideLabel
          isDisabled={members.isPending || members.isError}
          value={search.responsable ?? ''}
          onChange={(value) => updateSearch({ responsable: value })}
          options={[
            { value: '', label: 'Todas las personas' },
            ...(members.data ?? []).map((member) => ({ value: member.id, label: member.label })),
          ]}
        />
      </section>

      <div className="text-muted-foreground flex min-h-6 items-center justify-between gap-3 text-sm">
        <output aria-live="polite">
          {projects.isPending
            ? 'Cargando proyectos…'
            : projects.isError
              ? 'No se pudo actualizar el listado'
              : `${projects.data.count} proyectos`}
        </output>
        {hasFilters ? (
          <Button
            variant="ghost"
            onPress={() => updateSearch({ q: '', tipo: 'all', responsable: '' })}
          >
            Limpiar filtros
          </Button>
        ) : null}
      </div>

      {projects.isPending ? (
        <div aria-busy="true" className="space-y-3">
          {[0, 1, 2].map((item) => (
            <div key={item} className="bg-muted h-52 animate-pulse rounded-xl" />
          ))}
          <output className="sr-only">Cargando proyectos…</output>
        </div>
      ) : null}
      {projects.isError ? (
        <div role="alert" className="border-destructive rounded-lg border p-4 text-sm">
          <p>No se pudieron cargar los proyectos: {projects.error.message}</p>
          <Button variant="outline" className="mt-3" onPress={() => void projects.refetch()}>
            Reintentar
          </Button>
        </div>
      ) : null}
      {projects.isSuccess && projects.data.items.length === 0 ? (
        <EmptyPanel
          icon={<FolderOpenIcon />}
          title={
            projects.data.count === 0
              ? 'Aún no hay presupuestos aceptados'
              : 'Sin proyectos con estos filtros'
          }
          description={
            projects.data.count === 0
              ? 'Los presupuestos aceptados aparecerán aquí sin crear trabajos ni contratos automáticamente.'
              : 'Prueba otros filtros o limpia la búsqueda para ver más proyectos.'
          }
        >
          {projects.data.count === 0 ? (
            <Link to="/presupuestos" className="text-primary underline">
              Ver presupuestos
            </Link>
          ) : null}
        </EmptyPanel>
      ) : null}
      {projects.data?.items.length ? (
        <div className="grid gap-3 xl:grid-cols-2">
          {projects.data.items.map((project) => (
            <ProjectCard key={project.estimateId} tenantId={tenant.id} project={project} />
          ))}
        </div>
      ) : null}
      {projects.data && projects.data.count > projects.data.pageSize ? (
        <div className="flex items-center justify-between gap-3 pt-2">
          <Button
            variant="outline"
            isDisabled={page === 0}
            onPress={() => updateSearch({ pagina: Math.max(0, page - 1) })}
          >
            Anterior
          </Button>
          <span className="text-muted-foreground text-sm">
            Página {page + 1} de {Math.ceil(projects.data.count / projects.data.pageSize)}
          </span>
          <Button
            variant="outline"
            isDisabled={(page + 1) * projects.data.pageSize >= projects.data.count}
            onPress={() => updateSearch({ pagina: page + 1 })}
          >
            Siguiente
          </Button>
        </div>
      ) : null}
    </div>
  )
}
