import { Badge, Button, Card, CardContent, Input } from '@doscientos/ui'
import { FolderOpenIcon } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useMemo } from 'react'

import { projectSummaryQuery } from '@/features/ledger/application/accounting-project-queries'
import type { AccountingProject } from '@/features/ledger/domain/accounting-project'
import { ProjectFinancialSummary } from '@/features/ledger/ui/project-financial-summary'
import { loadWorkMemberOptions } from '@/features/work-orders/application/work-order-actions'
import { formatEuros } from '@/shared/domain/money'
import { useTenantData } from '@/shared/store/store'
import { SelectField } from '@/shared/ui/form'
import { EmptyPanel } from '@/shared/ui/page-states'
import { WorkspacePageHeading } from '@/shared/ui/workspace-page-chrome'

import { projectsQuery, type ProjectOverview } from '../application/project-actions'
import { projectStatusLabel } from '../domain/project-progress'

type ProjectState = 'active' | 'completed' | 'canceled' | 'all'
type ProjectType = 'work' | 'contract' | 'all'

function dateLabel(value: string | null) {
  if (!value) return null
  const date = new Date(`${value.slice(0, 10)}T12:00:00`)
  return new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' }).format(date)
}

function statusVariant(status: ProjectOverview['status']) {
  if (status === 'completed') return 'success'
  if (status === 'canceled') return 'danger'
  if (status === 'in_progress') return 'info'
  if (status === 'planned') return 'info'
  return 'neutral'
}

function ProgressBar({ value }: { value: number }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Avance</span>
        <span className="font-medium tabular-nums">{value.toLocaleString('es-ES')} %</span>
      </div>
      <progress
        aria-label="Avance del proyecto"
        max={100}
        value={Math.min(100, Math.max(0, value))}
        className="bg-muted [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary [&::-moz-progress-bar]:bg-primary h-2 w-full overflow-hidden rounded-full"
      />
    </div>
  )
}

function projectForAccounting(project: ProjectOverview): AccountingProject {
  return {
    id: project.estimateId,
    title: project.title,
    number: project.estimateNumber,
    clientName: project.clientName,
    targets: project.workOrderId
      ? [{ id: project.workOrderId, kind: 'work', status: project.workStatus ?? 'ready' }]
      : project.contractId
        ? [{ id: project.contractId, kind: 'contract', status: project.contractStatus ?? 'draft' }]
        : [],
  }
}

function ProjectCard({ tenantId, project }: { tenantId: string; project: ProjectOverview }) {
  const financials = useQuery(projectSummaryQuery(tenantId, projectForAccounting(project)))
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
    <Card>
      <CardContent className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <Link
              to="/proyectos/$estimateId"
              params={{ estimateId: project.estimateId }}
              className="focus-visible:ring-ring block rounded-md outline-none focus-visible:ring-2"
            >
              <h2 className="text-primary font-semibold break-words hover:underline">
                {project.title}
              </h2>
              <p className="text-muted-foreground mt-1 text-sm break-words">
                {project.estimateNumber} · {project.clientName}
              </p>
            </Link>
          </div>
          <Badge variant={statusVariant(project.status)}>
            {projectStatusLabel(project.status)}
          </Badge>
        </div>

        {project.destination === 'contract' ? (
          <p className="border-border bg-muted/30 rounded-lg border p-3 text-sm">
            Servicio recurrente · cumplimiento por periodo o visita. No se calcula un avance global.
          </p>
        ) : project.progressPercent === null ? (
          <p className="text-muted-foreground text-sm">Este presupuesto no tiene partidas.</p>
        ) : (
          <ProgressBar value={project.progressPercent} />
        )}

        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <p className="text-muted-foreground">Fechas</p>
            <p className={isLate ? 'text-destructive font-medium' : 'font-medium'}>
              {start ? dateLabel(start) : 'Sin inicio previsto'}
              {end ? ` – ${dateLabel(end)}` : ''}
              {isLate ? ' · Retrasado' : ''}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground">Presupuesto aceptado</p>
            <p className="font-medium tabular-nums">{formatEuros(project.acceptedNetCents)}</p>
          </div>
        </div>

        <div className="border-border border-t pt-4">
          {financials.isPending ? (
            <output className="text-muted-foreground text-sm">Cargando rentabilidad…</output>
          ) : financials.isError ? (
            <p role="alert" className="text-warning text-sm">
              Rentabilidad no disponible. Revisa los permisos o abre la ficha del proyecto.
            </p>
          ) : (
            <>
              <ProjectFinancialSummary amounts={financials.data} />
              <p className="text-muted-foreground mt-2 text-xs">
                {financials.data.marginCents === null
                  ? 'Margen pendiente: puede faltar facturación o revisión de costes.'
                  : financials.data.hasContracts
                    ? 'Margen provisional según facturación y costes registrados.'
                    : 'Margen calculado con costes revisados y facturación registrada.'}
              </p>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-muted-foreground text-xs">
            {project.workOrderId
              ? `Responsable ${project.responsibleUserId ? 'asignado' : 'pendiente de asignar'}`
              : project.contractId
                ? `Responsable ${project.contractResponsibleUserId ? 'asignado' : 'pendiente de asignar'}`
                : 'Pendiente de planificación'}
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
      <p className="text-muted-foreground text-sm">
        Presupuestos aceptados, su ejecución y los partes de trabajo asociados.
      </p>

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
