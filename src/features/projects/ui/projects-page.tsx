import { Badge, Button, Input } from '@doscientos/ui'
import {
  FolderOpenIcon,
  CalendarBlankIcon,
  UserCircleIcon,
  ArrowUpRightIcon,
  CaretDownIcon,
  HardHatIcon,
  RepeatIcon,
} from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useMemo, useState, useEffect, useRef } from 'react'

import { ProjectFinancialSummary, projectSummaryQuery } from '@/features/ledger/project-accounting'
import { loadWorkMemberOptions } from '@/features/work-orders/application/work-order-actions'
import { formatEuros } from '@/shared/domain/money'
import { statusVariant as statusVariantOf } from '@/shared/domain/status'
import { useTenantData } from '@/shared/store/store'
import { SelectField } from '@/shared/ui/form'
import { EmptyPanel } from '@/shared/ui/page-states'
import { WorkspacePageHeading } from '@/shared/ui/workspace-page-chrome'

import { projectsQuery, type ProjectOverview } from '../application/project-actions'
import type { ProjectListSearch } from '../domain/project-navigation'
import { projectStatusPresentation } from '../domain/project-progress'

type ProjectState =
  | 'active'
  | 'pending'
  | 'planned'
  | 'in_progress'
  | 'completed'
  | 'canceled'
  | 'all'
type ProjectType = 'work' | 'contract' | 'all'

const shortDate = new Intl.DateTimeFormat('es-ES', {
  dateStyle: 'medium',
  timeZone: 'Europe/Madrid',
})
const calendarDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' })
function dateLabel(value: string | null) {
  if (!value) return null
  const date = new Date(value.length === 10 ? value + 'T12:00:00Z' : value)
  return shortDate.format(date)
}

function statusVariant(status: ProjectOverview['status']) {
  if (status === 'completed') return statusVariantOf('completed')
  if (status === 'canceled') return statusVariantOf('canceled')
  if (status === 'in_progress') return statusVariantOf('inProgress')
  if (status === 'planned') return statusVariantOf('scheduled')
  return statusVariantOf('pending')
}

function Financials({ tenantId, estimateId }: { tenantId: string; estimateId: string }) {
  const financials = useQuery(projectSummaryQuery(tenantId, estimateId))
  return (
    <div className="pt-3">
      {financials.isPending ? (
        <output>Cargando rentabilidad…</output>
      ) : financials.isError ? (
        <Button variant="outline" onPress={() => void financials.refetch()}>
          Reintentar carga de rentabilidad
        </Button>
      ) : (
        <ProjectFinancialSummary amounts={financials.data} />
      )}
    </div>
  )
}
function ProjectCard({
  tenantId,
  project,
  names,
  search,
}: {
  tenantId: string
  project: ProjectOverview
  names: Map<string, string>
  search: ProjectListSearch
}) {
  const state = projectStatusPresentation(project)
  const [showFinancials, setShowFinancials] = useState(false)
  const contract = project.conversionDestination === 'contract'
  const Icon = contract ? RepeatIcon : HardHatIcon
  const responsible = contract ? project.contractResponsibleUserId : project.responsibleUserId
  const progress = contract ? null : project.progressPercent
  const start = contract ? project.contractStartsOn : project.plannedStartAt
  const end = contract ? project.contractEndsOn : project.plannedEndAt
  const isLate =
    !!end &&
    calendarDay.format(new Date(end)) < calendarDay.format(new Date()) &&
    project.status !== 'completed' &&
    project.status !== 'canceled'
  const targetLink = project.workOrderId
    ? ({ to: '/trabajos/$workOrderId', params: { workOrderId: project.workOrderId } } as const)
    : project.contractId
      ? ({ to: '/contratos/$contractId', params: { contractId: project.contractId } } as const)
      : undefined

  return (
    <article className="bg-card text-card-foreground border-border hover:border-primary/50 focus-within:border-primary flex min-w-0 flex-col rounded-lg border motion-safe:transition-colors">
      <Link
        to="/proyectos/$estimateId"
        params={{ estimateId: project.estimateId }}
        search={search}
        className="group focus-visible:ring-ring flex flex-1 flex-col gap-3 rounded-t-lg p-4 outline-none focus-visible:ring-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-muted-foreground flex min-w-0 items-center gap-2 font-medium">
            <Icon aria-hidden="true" className="text-primary size-4 shrink-0" />
            {contract ? 'Contrato' : 'Trabajo'}
            <span className="truncate">{project.estimateNumber}</span>
          </span>
          <Badge variant={statusVariant(state.status)}>{state.label}</Badge>
        </div>
        <div className="[overflow-wrap:anywhere]">
          <h2 className="group-hover:text-primary text-base leading-snug font-semibold">
            {project.title}
          </h2>
          <p className="text-muted-foreground mt-1 text-sm">{project.clientName}</p>
        </div>
        <div className="mt-auto flex flex-wrap items-end justify-between gap-x-5 gap-y-2 pt-1">
          <div className="min-w-0">
            <span className="text-muted-foreground text-xs">Presupuesto sin IVA</span>
            <p className="text-lg font-semibold tracking-tight [overflow-wrap:anywhere] tabular-nums">
              {formatEuros(project.acceptedNetCents)}
            </p>
          </div>
          {progress !== null ? (
            <div className="min-w-24 flex-1 pb-1.5">
              <div className="mb-1.5 flex justify-between gap-2 text-xs">
                <span className="text-muted-foreground">Avance</span>
                <strong className="font-medium tabular-nums">
                  {progress.toLocaleString('es-ES')} %
                </strong>
              </div>
              <div className="bg-muted h-1.5 overflow-hidden rounded-full">
                <div className="bg-primary h-full rounded-full" style={{ width: progress + '%' }} />
              </div>
            </div>
          ) : null}
        </div>
        <div className="text-muted-foreground grid gap-2 text-sm">
          <div className="flex items-center gap-2">
            <CalendarBlankIcon aria-hidden="true" className="size-4 shrink-0" />
            <span className={isLate ? 'text-destructive font-medium' : ''}>
              {isLate ? 'Fuera de plazo · ' : ''}
              {start ? dateLabel(start) : end ? 'Hasta' : 'Sin fechas'}
              {end ? (start ? ' – ' : ' ') + dateLabel(end) : ''}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <UserCircleIcon aria-hidden="true" className="size-4 shrink-0" />
            <span className="truncate">
              {responsible ? (names.get(responsible) ?? 'Responsable asignado') : 'Sin responsable'}
            </span>
          </div>
        </div>
      </Link>
      <div className="border-border relative border-t px-4 text-sm">
        <details
          className="group"
          onToggle={(event) => setShowFinancials(event.currentTarget.open)}
        >
          <summary className="hover:text-primary focus-visible:ring-ring flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 rounded-sm font-medium focus-visible:ring-2">
            Rentabilidad
            <CaretDownIcon aria-hidden="true" className="size-3 group-open:rotate-180" />
          </summary>
          {showFinancials ? (
            <div className="pb-3">
              <Financials tenantId={tenantId} estimateId={project.estimateId} />
            </div>
          ) : null}
        </details>
        {targetLink ? (
          <Link
            {...targetLink}
            className="text-primary absolute top-0 right-4 inline-flex min-h-11 items-center gap-1 font-medium hover:underline"
          >
            {project.workOrderId ? 'Trabajo' : 'Contrato'}
            <ArrowUpRightIcon aria-hidden="true" className="size-4" />
          </Link>
        ) : null}
      </div>
    </article>
  )
}
const grid = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))] items-start gap-4'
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
    staleTime: 60_000,
    queryKey: ['project-responsibles', tenant.id],
    queryFn: () => loadWorkMemberOptions(tenant.id),
  })
  const names = useMemo(
    () => new Map((members.data ?? []).map((member) => [member.id, member.label])),
    [members.data],
  )
  const [draft, setDraft] = useState(search.q ?? '')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [lastQuery, setLastQuery] = useState(search.q)
  if (lastQuery !== search.q) {
    setLastQuery(search.q)
    setDraft(search.q ?? '')
  }
  useEffect(() => () => clearTimeout(timer.current), [search.q])
  const hasFilters = Boolean(
    state !== 'active' || draft || search.q || type !== 'all' || search.responsable,
  )
  const emptyWorkspace =
    !search.q && type === 'all' && !search.responsable && page === 0 && state === 'all'
  const updateSearch = (next: Partial<typeof search>, replace = false) =>
    void navigate({
      replace,
      resetScroll: next.pagina !== undefined,
      search: (previous) => ({ ...previous, ...next, pagina: next.pagina ?? 0 }),
    })

  return (
    <div className="min-w-0 space-y-4">
      <WorkspacePageHeading title="Proyectos" />

      <section
        aria-label="Filtros de proyectos"
        className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[1.5fr_1fr_1fr_1.2fr]"
      >
        <Input
          aria-label="Buscar proyecto"
          placeholder="Proyecto, cliente o presupuesto"
          value={draft}
          onChange={(event) => {
            const value = event.target.value
            setDraft(value)
            clearTimeout(timer.current)
            timer.current = setTimeout(() => updateSearch({ q: value.trim() }, true), 250)
          }}
          className="min-w-0"
        />
        <SelectField
          label="Estado del proyecto"
          hideLabel
          value={state}
          onChange={(value) => updateSearch({ estado: (value || 'active') as typeof state })}
          options={[
            { value: 'active', label: 'Activos y pendientes' },
            { value: 'pending', label: 'Pendientes' },
            { value: 'planned', label: 'Planificados' },
            { value: 'in_progress', label: 'En curso' },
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
            { value: 'work', label: 'Trabajos' },
            { value: 'contract', label: 'Contratos' },
          ]}
        />
        <SelectField
          label="Persona responsable"
          hideLabel
          isDisabled={members.isPending || members.isError}
          value={search.responsable ?? ''}
          onChange={(value) => updateSearch({ responsable: value })}
          options={[
            { value: '', label: 'Todos los responsables' },
            ...(members.data ?? []).map((member) => ({ value: member.id, label: member.label })),
          ]}
        />
      </section>

      {members.isError ? (
        <Button variant="outline" onPress={() => void members.refetch()}>
          Reintentar carga de responsables
        </Button>
      ) : null}
      <div className="text-muted-foreground flex min-h-6 items-center justify-between gap-3 text-sm">
        <output aria-live="polite">
          {projects.isPending
            ? 'Cargando proyectos…'
            : projects.isError
              ? 'No se pudo actualizar el listado'
              : `${projects.data.count} ${projects.data.count === 1 ? 'proyecto' : 'proyectos'}`}
        </output>
        {hasFilters ? (
          <Button
            variant="ghost"
            onPress={() => {
              clearTimeout(timer.current)
              setDraft('')
              updateSearch({
                q: undefined,
                tipo: undefined,
                responsable: undefined,
                estado: undefined,
              })
            }}
          >
            Limpiar filtros
          </Button>
        ) : null}
      </div>

      {projects.isPending ? (
        <div aria-busy="true" className={grid}>
          {[0, 1, 2].map((item) => (
            <div key={item} className="bg-muted h-72 rounded-lg motion-safe:animate-pulse" />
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
            emptyWorkspace ? 'Aún no hay presupuestos aceptados' : 'No hay proyectos en esta vista'
          }
          description={
            emptyWorkspace
              ? 'Los presupuestos aceptados aparecerán aquí sin crear trabajos ni contratos automáticamente.'
              : 'Prueba con otro cliente o consulta todos los estados.'
          }
        >
          {emptyWorkspace ? (
            <Link to="/presupuestos" className="text-primary underline">
              Ver presupuestos
            </Link>
          ) : (
            <Button
              variant="outline"
              onPress={() => {
                clearTimeout(timer.current)
                setDraft('')
                updateSearch({
                  estado: 'all',
                  q: undefined,
                  tipo: undefined,
                  responsable: undefined,
                })
              }}
            >
              Ver todos los proyectos
            </Button>
          )}
        </EmptyPanel>
      ) : null}
      {projects.data?.items.length ? (
        <div className={grid}>
          {projects.data.items.map((project) => (
            <ProjectCard
              search={search}
              names={names}
              key={project.estimateId}
              tenantId={tenant.id}
              project={project}
            />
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
