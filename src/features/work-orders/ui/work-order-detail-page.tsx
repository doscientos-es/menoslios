import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  buttonVariants,
  toast,
} from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearch } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'

import { can, useSession } from '@/features/auth'
import { workTeamLabel, workTeamsQuery } from '@/features/work-teams'
import { estimateTotals } from '@/shared/domain/estimate'
import type { WorkPlanningHints } from '@/shared/domain/mcp-work-review'
import { formatEuros } from '@/shared/domain/money'
import { useActionLock } from '@/shared/lib/use-action-lock'
import { useTenantData } from '@/shared/store/store'
import { ContentError, ContentLoading } from '@/shared/ui/content-states'
import {
  WorkspaceBreadcrumb,
  WorkspacePageHeading,
  WorkspacePageTabs,
} from '@/shared/ui/workspace-page-chrome'

import {
  loadWorkMemberOptions,
  transitionWorkOrder,
  type WorkOrderStatus,
} from '../application/work-order-actions'
import { refreshWorkPlanningQueries, workOrderQuery } from '../application/work-planning-queries'
import type { WorkOrderTab } from '../domain/work-order-navigation'
import { WorkCostsPanel } from './work-costs-panel'
import { WorkDaysPlanner } from './work-days-planner'
import { WorkExtrasPanel } from './work-extras-panel'
import { WorkOrderNavigation } from './work-order-navigation'
import { WorkPlanForm } from './work-plan-form'
import { WorkProfitabilityPanel } from './work-profitability-panel'
import { WorkStatusBadge, workStatusLabels } from './work-status-badge'
import { WorkStructurePanel } from './work-structure-panel'

const structureEventLabels = {
  phase_added: 'Fase añadida',
  task_added: 'Tarea añadida',
  task_status_changed: 'Estado de tarea actualizado',
  checklist_item_added: 'Comprobación añadida',
  checklist_item_changed: 'Comprobación actualizada',
}

const nextActions: Partial<
  Record<WorkOrderStatus, Array<{ status: WorkOrderStatus; label: string }>>
> = {
  ready: [
    { status: 'scheduled', label: 'Marcar como planificado' },
    { status: 'in_progress', label: 'Iniciar trabajo' },
    { status: 'canceled', label: 'Cancelar trabajo' },
  ],
  scheduled: [
    { status: 'in_progress', label: 'Iniciar trabajo' },
    { status: 'canceled', label: 'Cancelar trabajo' },
  ],
  in_progress: [
    { status: 'completed', label: 'Completar trabajo' },
    { status: 'canceled', label: 'Cancelar trabajo' },
  ],
}

export function WorkOrderDetailPage({
  workOrderId,
  focusPlanning = false,
  mcpPlanning,
}: {
  workOrderId: string
  focusPlanning?: boolean
  mcpPlanning?: {
    userId: string
    companyId: string
    workOrderId: string
    hints: WorkPlanningHints
  }
}) {
  const { tenant } = useTenantData()
  const session = useSession()
  const queryClient = useQueryClient()
  const search = useSearch({ from: '/trabajos/$workOrderId' })
  const showCosts = can(session?.role, 'work:costs')
  const requestedTab: WorkOrderTab =
    focusPlanning || mcpPlanning ? 'planificacion' : (search.seccion ?? 'resumen')
  const tab: WorkOrderTab = requestedTab === 'costes' && !showCosts ? 'resumen' : requestedTab
  const teams = useQuery(workTeamsQuery(tenant.id))
  const orderQuery = workOrderQuery(tenant.id, workOrderId)
  const { queryKey } = orderQuery
  const work = useQuery(orderQuery)
  const members = useQuery({
    queryKey: ['work-member-options', tenant.id],
    queryFn: () => loadWorkMemberOptions(tenant.id),
  })
  const [changing, setChanging] = useState(false)
  const statusLock = useActionLock()
  const [cancelOpen, setCancelOpen] = useState(false)
  const mcpHints =
    mcpPlanning?.workOrderId === workOrderId &&
    mcpPlanning.companyId === tenant.id &&
    mcpPlanning.userId === session?.userId
      ? mcpPlanning.hints
      : undefined
  const pendingOperation = useRef<{ status: WorkOrderStatus; id: string } | null>(null)

  const planning = useRef<HTMLElement>(null)
  const planningLoaded = Boolean(work.data)
  useEffect(() => {
    if (!focusPlanning || !planningLoaded || tab !== 'planificacion') return
    planning.current?.focus({ preventScroll: true })
    planning.current?.scrollIntoView()
  }, [focusPlanning, planningLoaded, tab])

  function refreshPlanViews(originEstimateId: string | null) {
    return refreshWorkPlanningQueries(queryClient, tenant.id, workOrderId, originEstimateId)
  }

  async function changeStatus(status: WorkOrderStatus) {
    if (!work.data || changing) return
    const operation =
      pendingOperation.current?.status === status
        ? pendingOperation.current
        : { status, id: crypto.randomUUID() }
    if (!statusLock.acquire()) return
    pendingOperation.current = operation
    setChanging(true)
    try {
      await transitionWorkOrder(tenant.id, work.data, status, operation.id)
      setCancelOpen(false)
      pendingOperation.current = null
      await refreshPlanViews(work.data.origin_estimate_id)
      toast.success('Estado del trabajo actualizado')
    } catch (error) {
      toast.error('No se pudo cambiar el estado', {
        description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
      })
      await queryClient.invalidateQueries({ queryKey })
    } finally {
      statusLock.release()
      setChanging(false)
    }
  }

  if (work.isPending || work.isError) {
    const feedback = work.isPending ? (
      <ContentLoading
        label={focusPlanning ? 'Cargando planificación…' : 'Cargando trabajo…'}
        layout="detail"
      />
    ) : (
      <ContentError
        title={
          focusPlanning ? 'No se pudo cargar la planificación.' : 'No se pudo cargar el trabajo'
        }
        {...(focusPlanning ? { description: 'El trabajo ya está vinculado al presupuesto.' } : {})}
        onRetry={() => work.refetch()}
      />
    )
    if (focusPlanning) return feedback
    return (
      <div className="space-y-6">
        <WorkspacePageHeading
          breadcrumb={
            <WorkspaceBreadcrumb label="Ruta de trabajos" current={'Trabajo'}>
              <Link to="/trabajos" className="hover:text-foreground">
                Trabajos
              </Link>
            </WorkspaceBreadcrumb>
          }
          title="Trabajo"
        />
        <WorkspacePageTabs>
          <WorkOrderNavigation workOrderId={workOrderId} tab={tab} showCosts={showCosts} />
        </WorkspacePageTabs>
        {feedback}
      </div>
    )
  }

  const order = work.data
  const assignedTeam = teams.data?.find((team) => team.id === order.work_team_id)
  const totals = order.scope ? estimateTotals(order.scope) : null
  return (
    <div className="space-y-6">
      <WorkspacePageHeading
        breadcrumb={
          <WorkspaceBreadcrumb label="Ruta de trabajos" current={order.title}>
            <Link to="/trabajos" className="hover:text-foreground">
              Trabajos
            </Link>
          </WorkspaceBreadcrumb>
        }
        title={order.title}
        actions={
          <>
            <WorkStatusBadge
              status={order.status}
              hasPlannedDate={Boolean(order.planned_start_at)}
            />
            {order.status === 'completed' &&
            session?.tenantId === tenant.id &&
            session.role === 'admin' ? (
              <Link
                to="/facturas"
                search={{ tab: 'trabajos', trabajo: order.id }}
                className={buttonVariants({ size: 'sm' })}
              >
                Revisar facturación
              </Link>
            ) : null}
            <Link
              to="/trabajos"
              search={{ tab: 'anteriores' }}
              className={buttonVariants({ size: 'sm', variant: 'outline' })}
            >
              Volver a trabajos anteriores
            </Link>
          </>
        }
      />
      <WorkspacePageTabs>
        <WorkOrderNavigation workOrderId={order.id} tab={tab} showCosts={showCosts} />
      </WorkspacePageTabs>
      {tab !== 'resumen' ? (
        <p className="text-muted-foreground max-w-2xl text-sm wrap-anywhere">
          {order.customerName}
        </p>
      ) : null}

      <AlertDialog
        open={cancelOpen}
        onOpenChange={(open) => {
          if (!changing) setCancelOpen(open)
        }}
      >
        <AlertDialogContent size="sm" className="app-dialog--alert">
          <AlertDialogHeader>
            <AlertDialogTitle>¿Cancelar este trabajo?</AlertDialogTitle>
            <AlertDialogDescription>
              «{order.title}» pasará a Cancelado. Su historial se conserva.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" isDisabled={changing} onPress={() => setCancelOpen(false)}>
              Volver
            </Button>
            <Button
              variant="destructive"
              isDisabled={changing}
              onPress={() => void changeStatus('canceled')}
            >
              {changing ? 'Cancelando…' : 'Cancelar trabajo'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {tab === 'resumen' ? (
        <section aria-label="Resumen" className="space-y-4 wrap-anywhere">
          {order.publicationSource === 'migration' ||
          order.acceptance?.mode === 'legacy_unverified' ? (
            <p className="border-warning/40 bg-warning/5 rounded-lg border p-3 text-sm">
              Este trabajo procede de datos anteriores a la conservación de versiones o evidencia de
              aceptación. Revisa el documento original antes de ejecutar.
            </p>
          ) : null}

          {order.origin_estimate_id && order.status === 'ready' && !order.planned_start_at ? (
            <output className="border-primary/20 bg-primary/5 block rounded-lg border p-4 text-sm">
              <p className="font-medium">Pendiente de programar</p>
              <p className="text-muted-foreground mt-1">
                El cliente y el alcance aceptado ya están cargados; falta indicar cuándo se
                realizará.
              </p>
              {order.kind === 'installation' && can(session?.role, 'visits:write') ? (
                <Link
                  to="/trabajos/$workOrderId"
                  params={{ workOrderId: order.id }}
                  search={{ seccion: 'planificacion' }}
                  className={buttonVariants({ size: 'sm', variant: 'outline', className: 'mt-3' })}
                >
                  Elegir días de trabajo
                </Link>
              ) : null}
            </output>
          ) : null}

          <Card>
            <CardHeader className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <CardTitle>{order.customerName || 'Equipo, responsable y fechas'}</CardTitle>
                {order.locationName ? (
                  <p className="text-muted-foreground text-sm">{order.locationName}</p>
                ) : null}
              </div>
              {can(session?.role, 'work:write') && nextActions[order.status]?.length ? (
                <div role="group" aria-label="Estado" className="flex flex-wrap items-center gap-2">
                  {nextActions[order.status]
                    ?.filter((action) => action.status !== 'scheduled' || order.planned_start_at)
                    .map((action, index) => (
                      <Button
                        key={action.status}
                        variant={action.status === 'canceled' || index > 0 ? 'outline' : 'default'}
                        isDisabled={changing}
                        onPress={() =>
                          action.status === 'canceled'
                            ? setCancelOpen(true)
                            : void changeStatus(action.status)
                        }
                      >
                        {action.label}
                      </Button>
                    ))}
                </div>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <dl
                aria-label="Equipo, responsable y fechas"
                className="border-border grid grid-cols-2 gap-4 border-t pt-4 sm:grid-cols-3"
              >
                <div>
                  <dt className="text-muted-foreground text-xs">Equipo</dt>
                  <dd className="mt-1 font-medium">
                    {order.work_team_id
                      ? teams.isPending
                        ? 'Cargando…'
                        : teams.isError
                          ? 'No se pudo cargar el equipo'
                          : assignedTeam
                            ? workTeamLabel(assignedTeam)
                            : 'Equipo no disponible'
                      : 'Sin equipo asignado'}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground text-xs">Responsable</dt>
                  <dd className="mt-1 font-medium">
                    {order.responsible_user_id
                      ? (members.data?.find((member) => member.id === order.responsible_user_id)
                          ?.label ?? 'Miembro del equipo')
                      : 'Sin asignar'}
                  </dd>
                </div>
                <div className="max-sm:col-span-2">
                  <dt className="text-muted-foreground text-xs">
                    {order.origin_estimate_id && order.kind === 'installation'
                      ? 'Periodo orientativo'
                      : 'Previsto'}
                  </dt>
                  <dd className="mt-1 font-medium tabular-nums">
                    {order.planned_start_at
                      ? order.planned_all_day
                        ? new Date(order.planned_start_at).toLocaleDateString('es-ES', {
                            timeZone: 'UTC',
                          })
                        : new Date(order.planned_start_at).toLocaleString('es-ES', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })
                      : 'Sin fecha'}
                    {order.planned_end_at
                      ? ` → ${order.planned_all_day ? new Date(order.planned_end_at).toLocaleDateString('es-ES', { timeZone: 'UTC' }) : new Date(order.planned_end_at).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })}`
                      : ''}
                  </dd>
                </div>
              </dl>
              {order.actual_start_at ? (
                <p>
                  Iniciado: {new Date(order.actual_start_at).toLocaleString('es-ES')}
                  {order.actual_end_at
                    ? ` · Finalizado: ${new Date(order.actual_end_at).toLocaleString('es-ES')}`
                    : ''}
                </p>
              ) : null}
              {order.scope && order.acceptance && totals && order.description ? (
                <p className="border-border border-t pt-3 whitespace-pre-line">
                  {order.description}
                </p>
              ) : null}
              {order.origin_estimate_id && order.kind === 'installation' ? (
                <p className="text-muted-foreground text-xs">
                  Los días de agenda se gestionan en «Planear trabajo» y no modifican este periodo
                  ni el estado de la obra.
                </p>
              ) : null}
            </CardContent>
          </Card>

          {order.scope && order.acceptance && totals ? (
            <Card>
              <CardHeader>
                <CardTitle>Origen y alcance aceptado</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div className="flex flex-wrap justify-between gap-3">
                  <p>
                    Presupuesto{' '}
                    {order.origin_estimate_id ? (
                      <Link
                        to="/presupuestos/$estimateId"
                        params={{ estimateId: order.origin_estimate_id }}
                        className="text-primary underline"
                      >
                        {order.scope.number}
                      </Link>
                    ) : (
                      order.scope.number
                    )}
                  </p>
                  <p className="text-primary font-semibold tabular-nums">
                    Total acordado: {formatEuros(totals.totalCents)}
                  </p>
                </div>
                {order.customerAddress ? (
                  <p className="text-muted-foreground">
                    Dirección indicada en el presupuesto: {order.customerAddress}
                  </p>
                ) : null}
                <p className="text-muted-foreground">
                  {order.acceptance.mode === 'office_manual'
                    ? `Aceptación registrada por oficina a nombre de ${order.acceptance.responded_by ?? 'cliente no identificado'}`
                    : order.acceptance.responded_by
                      ? `Aceptado por ${order.acceptance.responded_by}`
                      : 'Aceptación histórica sin identidad verificable'}
                  {order.acceptance.responded_at
                    ? ` · ${new Date(order.acceptance.responded_at).toLocaleString('es-ES')}`
                    : ''}
                </p>
                {order.acceptance.mode === 'office_manual' ? (
                  <p className="border-warning/40 bg-warning/5 rounded-lg border p-3 text-sm">
                    La aceptación se registró manualmente; Menos Líos no capturó una firma del
                    cliente.
                    {order.acceptance.evidence_description
                      ? ` Evidencia indicada: ${order.acceptance.evidence_description}`
                      : ''}
                  </p>
                ) : null}
                <ul className="border-border divide-y border-y">
                  {order.scope.lines.map((line) => (
                    <li key={line.id} className="flex justify-between gap-3 py-2">
                      <span>{line.description}</span>
                      <span className="shrink-0 tabular-nums">
                        {line.quantity} {line.unit}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>
                  {order.originKind === 'incident'
                    ? 'Trabajo creado desde una incidencia'
                    : 'Trabajo creado manualmente'}
                </CardTitle>
              </CardHeader>
              {order.description ? (
                <CardContent className="text-sm whitespace-pre-line">
                  {order.description}
                </CardContent>
              ) : null}
            </Card>
          )}
        </section>
      ) : null}

      {tab === 'planificacion' ? (
        <section
          id="planificacion"
          ref={planning}
          tabIndex={-1}
          aria-label="Planificación"
          className="scroll-mt-4 space-y-4"
        >
          {can(session?.role, 'work:write') &&
          order.status !== 'completed' &&
          order.status !== 'canceled' ? (
            <WorkPlanForm
              key={order.updated_at}
              tenantId={tenant.id}
              order={order}
              {...(mcpHints && { mcpHints })}
              onSaved={() => refreshPlanViews(order.origin_estimate_id)}
            />
          ) : null}
          {order.origin_estimate_id &&
          order.kind === 'installation' &&
          can(session?.role, 'visits:write') ? (
            <details className="rounded-lg border p-3">
              <summary className="cursor-pointer text-sm font-medium">Visitas con horario</summary>
              <div className="pt-3">
                <WorkDaysPlanner
                  tenantId={tenant.id}
                  order={order}
                  clientAddress={order.customerAddress ?? ''}
                  embedded
                  onOrderChanged={() => refreshPlanViews(order.origin_estimate_id)}
                />
              </div>
            </details>
          ) : null}
        </section>
      ) : null}

      {tab === 'estructura' ? (
        <section aria-label="Estructura">
          <WorkStructurePanel
            tenantId={tenant.id}
            workOrderId={order.id}
            canWrite={
              can(session?.role, 'work:write') &&
              order.status !== 'completed' &&
              order.status !== 'canceled'
            }
            onChanged={async () => {
              await queryClient.invalidateQueries({ queryKey })
              await queryClient.invalidateQueries({ queryKey: ['work-orders', tenant.id] })
            }}
          />
        </section>
      ) : null}

      {showCosts && tab === 'costes' ? (
        <section aria-label="Costes" className="space-y-4">
          <WorkProfitabilityPanel
            tenantId={tenant.id}
            workOrderId={order.id}
            acceptedNetCents={totals?.subtotalCents ?? null}
          />

          <WorkCostsPanel tenantId={tenant.id} workOrderId={order.id} />

          <WorkExtrasPanel
            tenantId={tenant.id}
            workOrderId={order.id}
            canPropose={order.status !== 'completed' && order.status !== 'canceled'}
            acceptedBase={
              totals &&
              order.acceptance &&
              order.acceptance.mode !== 'legacy_unverified' &&
              order.origin_estimate_id
                ? { estimateId: order.origin_estimate_id, totalCents: totals.totalCents }
                : null
            }
          />
        </section>
      ) : null}

      {tab === 'historial' ? (
        <section aria-label="Historial">
          <Card>
            <CardHeader>
              <CardTitle>Historial</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-2 text-sm">
                {order.events.map((event) => (
                  <li key={event.id}>
                    <time dateTime={event.occurred_at} className="text-muted-foreground">
                      {new Date(event.occurred_at).toLocaleString('es-ES')}
                    </time>{' '}
                    ·{' '}
                    {event.kind === 'created'
                      ? order.origin_estimate_id
                        ? 'Trabajo creado desde presupuesto aceptado'
                        : order.originKind === 'incident'
                          ? 'Trabajo creado desde incidencia'
                          : 'Trabajo creado manualmente'
                      : event.kind === 'plan_changed'
                        ? 'Planificación actualizada'
                        : event.kind === 'status_changed'
                          ? `${workStatusLabels[event.payload.from ?? 'ready']} → ${workStatusLabels[event.payload.to ?? 'ready']}`
                          : structureEventLabels[event.kind]}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </section>
      ) : null}
    </div>
  )
}
