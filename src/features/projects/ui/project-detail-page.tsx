import { Badge, Card, CardContent, CardHeader, CardTitle, buttonVariants } from '@doscientos/ui'
import { CalendarBlankIcon, ClipboardTextIcon } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearch } from '@tanstack/react-router'

import { can, useSession } from '@/features/auth'
import { IncidentQuotePhotoPreview } from '@/features/incidents'
import { listVisitPhotoReferences } from '@/features/visits/application/visit-photo-actions'
import { loadWorkMemberOptions } from '@/features/work-orders/application/work-order-actions'
import { estimateTotals } from '@/shared/domain/estimate'
import { formatEuros } from '@/shared/domain/money'
import { statusVariant as statusVariantOf } from '@/shared/domain/status'
import { useTenantData } from '@/shared/store/store'
import { EmptyPanel, PageLoading, PageNotFound } from '@/shared/ui/page-states'
import { WorkspacePageHeading, WorkspacePageTabs } from '@/shared/ui/workspace-page-chrome'

import { projectQuery } from '../application/project-actions'
import { projectProgressPercent, projectStatusPresentation } from '../domain/project-progress'
import { ProjectBillingPanel } from './project-billing-panel'
import { ProjectBreadcrumb } from './project-breadcrumb'
import { ProjectExpensesPanel } from './project-expenses-panel'
import { ProjectHistoryPanel } from './project-history-panel'
import { ProjectInvoicesPanel } from './project-invoices-panel'
import { ProjectNavigation } from './project-navigation'
import { ProjectPlanningPanel } from './project-planning-panel'
import { ProjectProgressReportForm } from './project-progress-report-form'

function dateLabel(value: string | null | undefined) {
  if (!value) return 'Sin fecha'
  return new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'medium',
    timeZone: 'Europe/Madrid',
  }).format(new Date(value.length === 10 ? `${value}T12:00:00Z` : value))
}

function statusVariant(status: string) {
  if (status === 'completed') return statusVariantOf('completed')
  if (status === 'canceled') return statusVariantOf('canceled')
  if (status === 'in_progress') return statusVariantOf('inProgress')
  if (status === 'planned') return statusVariantOf('scheduled')
  return statusVariantOf('pending')
}

function ReportVisitPhotos({ tenantId, visitId }: { tenantId: string; visitId: string }) {
  const photos = useQuery({
    queryKey: ['project-visit-photos', tenantId, visitId],
    queryFn: () => listVisitPhotoReferences(tenantId, visitId),
    retry: false,
  })
  if (photos.isPending)
    return <output className="text-muted-foreground text-sm">Cargando fotos…</output>
  if (photos.isError)
    return (
      <p role="alert" className="text-warning text-sm">
        No se pudieron cargar las fotos de la visita.
      </p>
    )
  if (photos.data.length === 0) return null
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {photos.data.map((photo, index) => (
        <IncidentQuotePhotoPreview
          key={photo.id}
          tenantId={tenantId}
          visitId={visitId}
          photo={photo}
          number={index + 1}
        />
      ))}
    </ul>
  )
}

export function ProjectDetailPage({ estimateId }: { estimateId: string }) {
  const { tenant } = useTenantData()
  const session = useSession()
  const { seccion, ...listSearch } = useSearch({ from: '/proyectos/$estimateId' })
  const section = seccion ?? 'resumen'
  const query = useQuery(projectQuery(tenant.id, estimateId))
  const people = useQuery({
    staleTime: 60_000,
    queryKey: ['project-responsibles', tenant.id],
    queryFn: () => loadWorkMemberOptions(tenant.id),
  })

  if (query.isPending) return <PageLoading />
  if (query.isError)
    return (
      <PageNotFound
        title="No se pudo cargar el proyecto"
        description={query.error.message}
        backTo="/proyectos"
        backLabel="Volver a proyectos"
      />
    )

  const { overview, estimate, client, reports, visits } = query.data
  const state = projectStatusPresentation(overview)
  const canEditPlan =
    can(session?.role, 'work:write') &&
    overview.status !== 'canceled' &&
    overview.status !== 'completed'
  const confirmed = reports
    .filter((report) => report.status === 'confirmed')
    .sort((a, b) => (b.confirmedSequence ?? 0) - (a.confirmedSequence ?? 0))[0]
  const draft = reports
    .filter((report) => report.status === 'draft')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  const latestProgress = new Map(
    (confirmed?.lines ?? []).map((line) => [line.estimateLineId, line.progressPercent]),
  )
  const overallProgress = projectProgressPercent(
    estimate.lines,
    [...latestProgress].map(([estimateLineId, progressPercent]) => ({
      estimateLineId,
      progressPercent,
    })),
  )
  const teamLabelById = new Map((people.data ?? []).map((person) => [person.id, person.label]))
  const assignedUserId = overview.workOrderId
    ? overview.responsibleUserId
    : overview.contractResponsibleUserId
  const assignedPerson = assignedUserId ? teamLabelById.get(assignedUserId) : undefined
  const totals = estimateTotals(estimate)
  const recurring = overview.conversionDestination === 'contract'
  const start = recurring ? overview.contractStartsOn : overview.plannedStartAt
  const end = recurring ? overview.contractEndsOn : overview.plannedEndAt
  const progress = confirmed ? overallProgress : null
  const canFinish =
    overview.status !== 'canceled' &&
    overview.status !== 'completed' &&
    progress === 100 &&
    overview.workOrderId

  return (
    <div className="min-w-0 space-y-5 wrap-anywhere">
      <WorkspacePageHeading
        title={estimate.title}
        breadcrumb={
          <ProjectBreadcrumb
            listSearch={listSearch}
            clientId={overview.clientId}
            clientName={client?.name ?? overview.clientName}
          />
        }
        actions={
          <>
            <Badge variant={statusVariant(state.status)}>{state.label}</Badge>
            {section === 'resumen' && (overview.workOrderId || overview.contractId) ? (
              <Link
                to="/proyectos/$estimateId"
                params={{ estimateId: estimate.id }}
                search={{ ...listSearch, seccion: 'planificacion' }}
                className={buttonVariants({ size: 'sm' })}
              >
                <CalendarBlankIcon aria-hidden="true" />
                {start ? 'Ver planificación' : 'Planificación'}
              </Link>
            ) : null}
            {section === 'planificacion' &&
            overview.destination === 'contract' &&
            overview.contractId ? (
              <Link
                to="/contratos/$contractId"
                params={{ contractId: overview.contractId }}
                className={buttonVariants({ size: 'sm' })}
              >
                Abrir contrato
              </Link>
            ) : null}
          </>
        }
      />
      <WorkspacePageTabs>
        <ProjectNavigation estimateId={estimate.id} section={section} />
      </WorkspacePageTabs>

      {section === 'planificacion' ? (
        <ProjectPlanningPanel project={overview} canEdit={canEditPlan} />
      ) : null}
      {section === 'resumen' ? (
        <section aria-label="Resumen del proyecto" className="space-y-4">
          <div className="border-border bg-card grid grid-cols-2 overflow-hidden rounded-lg border sm:grid-cols-3">
            <section
              className="border-border col-span-2 min-w-0 space-y-1 border-b p-3 sm:col-span-1 sm:border-r sm:border-b-0 md:p-5"
              aria-label="Fechas previstas"
            >
              <h2 className="text-muted-foreground text-sm font-medium">Fechas previstas</h2>
              <p className="text-base font-semibold tracking-tight tabular-nums sm:text-xl">
                {start ? dateLabel(start) : end ? 'Hasta ' + dateLabel(end) : 'Sin fecha prevista'}
              </p>
              {start && end ? (
                <p className="text-muted-foreground text-sm">Hasta el {dateLabel(end)}</p>
              ) : null}
            </section>
            <section
              className="border-border min-w-0 space-y-1 border-r p-3 md:p-5"
              aria-label="Avance"
            >
              <h2 className="text-muted-foreground text-sm font-medium">Avance confirmado</h2>
              {recurring ? (
                <>
                  <p className="text-base font-semibold tracking-tight tabular-nums sm:text-xl">
                    Por visitas
                  </p>
                  <p className="text-muted-foreground text-sm">Servicio recurrente</p>
                </>
              ) : progress === null ? (
                <>
                  <p className="text-base font-semibold tracking-tight tabular-nums sm:text-xl">
                    Sin medición
                  </p>
                  <p className="text-muted-foreground text-sm">
                    {estimate.lines.length
                      ? 'Sin partes confirmados'
                      : 'Sin partidas en el presupuesto'}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-primary text-lg font-semibold tracking-tight wrap-anywhere tabular-nums sm:text-2xl">
                    {progress.toLocaleString('es-ES')} %
                  </p>
                  <progress
                    aria-label="Avance confirmado del proyecto"
                    max={100}
                    value={progress}
                    className="bg-muted [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary block h-2 w-full appearance-none overflow-hidden rounded-full"
                  />
                </>
              )}
            </section>
            <section className="min-w-0 space-y-1 p-3 md:p-5" aria-label="Importe aceptado">
              <h2 className="text-muted-foreground text-sm font-medium">Importe aceptado</h2>
              <p className="text-primary text-lg font-semibold tracking-tight wrap-anywhere tabular-nums sm:text-2xl">
                {formatEuros(totals.subtotalCents)}
              </p>
              <p className="text-muted-foreground text-sm">Sin IVA</p>
            </section>
          </div>
          {canFinish ? (
            <div className="border-border bg-muted/40 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
              <p className="text-sm font-medium">
                El avance está completo. Ya puedes revisar el cierre.
              </p>
              <Link
                to="/trabajos/$workOrderId"
                params={{ workOrderId: canFinish }}
                className={buttonVariants({ variant: 'outline', size: 'sm' })}
              >
                Revisar y finalizar el trabajo
              </Link>
            </div>
          ) : null}
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(17rem,0.7fr)]">
            <Card>
              <CardHeader>
                <CardTitle>Partidas y avance</CardTitle>
                {confirmed ? (
                  <p className="text-muted-foreground text-sm">
                    Último parte confirmado: {dateLabel(confirmed.reportDate)}
                  </p>
                ) : null}
              </CardHeader>
              <CardContent>
                {estimate.lines.length === 0 ? (
                  <p className="text-muted-foreground text-sm">
                    El presupuesto aceptado no contiene partidas.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {estimate.lines.map((line) => {
                      const lineProgress = latestProgress.get(line.id)
                      const latestLine = confirmed?.lines.find(
                        (entry) => entry.estimateLineId === line.id,
                      )
                      return (
                        <div
                          key={line.id}
                          className="border-border border-b pb-3 last:border-0 last:pb-0"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-medium break-words">{line.description}</p>
                              <p className="text-muted-foreground text-xs">
                                {line.quantity.toLocaleString('es-ES')} {line.unit}
                                {latestLine?.notes ? ` · ${latestLine.notes}` : ''}
                              </p>
                            </div>
                            <span className="shrink-0 text-sm font-semibold tabular-nums">
                              {lineProgress === undefined ? '—' : `${lineProgress} %`}
                            </span>
                          </div>
                          {lineProgress === undefined ? null : (
                            <div className="bg-muted mt-2 h-1.5 overflow-hidden rounded-full">
                              <div
                                className="bg-primary h-full"
                                style={{ width: lineProgress + '%' }}
                              />
                            </div>
                          )}
                          {latestLine?.correctionReason ? (
                            <p className="text-muted-foreground mt-1 text-xs">
                              Corrección: {latestLine.correctionReason}
                            </p>
                          ) : null}
                        </div>
                      )
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Datos del proyecto</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="divide-border divide-y text-sm">
                  <div className="space-y-1 pb-3">
                    <dt className="text-muted-foreground">Cliente</dt>
                    <dd className="font-medium break-words">
                      {client?.name ?? overview.clientName}
                    </dd>
                  </div>
                  <div className="space-y-1 py-3">
                    <dt className="text-muted-foreground">Responsable</dt>
                    <dd className="font-medium">
                      {assignedPerson ?? (assignedUserId ? 'Responsable asignado' : 'Sin asignar')}
                    </dd>
                  </div>
                  <div className="space-y-1 py-3">
                    <dt className="text-muted-foreground">Ubicación</dt>
                    <dd className="font-medium break-words">
                      {client?.address || overview.clientAddress || 'Sin ubicación registrada'}
                    </dd>
                  </div>
                  {overview.actualStartAt || overview.actualEndAt ? (
                    <div className="space-y-1 py-3">
                      <dt className="text-muted-foreground">Fechas reales</dt>
                      <dd className="font-medium">
                        {[overview.actualStartAt, overview.actualEndAt]
                          .filter(Boolean)
                          .map(dateLabel)
                          .join(' – ')}
                      </dd>
                    </div>
                  ) : null}
                </dl>
                <div className="border-border flex flex-wrap gap-3 border-t pt-3">
                  <Link
                    to="/presupuestos/$estimateId"
                    params={{ estimateId: estimate.id }}
                    className={buttonVariants({ variant: 'outline', size: 'sm' })}
                  >
                    Presupuesto {estimate.number}
                  </Link>
                  {overview.workOrderId ? (
                    <Link
                      to="/trabajos/$workOrderId"
                      params={{ workOrderId: overview.workOrderId }}
                      className={buttonVariants({ variant: 'outline', size: 'sm' })}
                    >
                      Abrir trabajo
                    </Link>
                  ) : overview.contractId ? (
                    <Link
                      to="/contratos/$contractId"
                      params={{ contractId: overview.contractId }}
                      className={buttonVariants({ variant: 'outline', size: 'sm' })}
                    >
                      Abrir contrato
                    </Link>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          </div>
          <ProjectInvoicesPanel scope={overview} />
        </section>
      ) : null}

      {/* El formulario de partes conserva su borrador aunque se cambie de pestaña. */}
      <section
        className={section === 'partes' ? 'space-y-3' : 'hidden'}
        aria-label="Partes de trabajo"
      >
        <div>
          <h2 className="text-lg font-semibold">Partes de trabajo</h2>
          <p className="text-muted-foreground text-sm">
            Cada porcentaje es acumulado. Los borradores no modifican el indicador general.
          </p>
        </div>
        {overview.destination === 'contract' ? (
          <EmptyPanel
            icon={<ClipboardTextIcon />}
            title="Seguimiento por visitas"
            description="Este servicio recurrente no tiene un alcance finito. Consulta los partes y el cumplimiento desde el contrato."
          >
            {overview.contractId ? (
              <Link
                to="/contratos/$contractId"
                params={{ contractId: overview.contractId }}
                className="text-primary underline"
              >
                Abrir contrato
              </Link>
            ) : null}
          </EmptyPanel>
        ) : estimate.lines.length > 0 ? (
          <ProjectProgressReportForm
            key={`${draft?.id ?? 'new'}:${draft?.revision ?? 0}`}
            tenantId={tenant.id}
            estimateId={estimate.id}
            workOrderId={overview.workOrderId}
            estimateLines={estimate.lines}
            previousProgress={latestProgress}
            progressSequence={confirmed?.confirmedSequence ?? 0}
            visits={visits}
            usedVisitIds={reports.flatMap((report) => (report.visitId ? [report.visitId] : []))}
            {...(draft ? { draft } : {})}
          />
        ) : (
          <EmptyPanel
            icon={<ClipboardTextIcon />}
            title="El presupuesto no tiene partidas"
            description="No se pueden registrar porcentajes hasta que exista un alcance por partidas en el presupuesto aceptado."
          />
        )}

        {reports.length === 0 ? (
          <p className="text-muted-foreground text-sm">Todavía no hay partes registrados.</p>
        ) : (
          <div className="bg-card divide-border border-border divide-y rounded-lg border">
            {reports.map((report) => {
              const person = teamLabelById.get(report.actorId) ?? 'Persona del equipo'
              return (
                <article key={report.id} className="space-y-3 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-medium">Parte del {dateLabel(report.reportDate)}</h3>
                      <p className="text-muted-foreground text-sm">Registrado por {person}</p>
                    </div>
                    <Badge
                      variant={
                        report.status === 'confirmed'
                          ? statusVariantOf('completed')
                          : statusVariantOf('draft')
                      }
                    >
                      {report.status === 'confirmed' ? 'Confirmado' : 'Borrador'}
                    </Badge>
                  </div>
                  {report.notes ? <p className="text-sm">{report.notes}</p> : null}
                  {report.hours > 0 ? (
                    <p className="text-sm">
                      <span className="font-medium">Horas registradas: </span>
                      {report.hours.toLocaleString('es-ES')}
                    </p>
                  ) : null}
                  {report.materials ? (
                    <p className="text-sm whitespace-pre-wrap">
                      <span className="font-medium">Materiales: </span>
                      {report.materials}
                    </p>
                  ) : null}
                  {report.incidents ? (
                    <p className="border-warning/40 bg-warning/5 rounded-lg border p-3 text-sm">
                      <span className="font-medium">Incidencias: </span>
                      {report.incidents}
                    </p>
                  ) : null}
                  {report.nextSteps ? (
                    <p className="text-muted-foreground text-sm">
                      <span className="font-medium">Próximos pasos: </span>
                      {report.nextSteps}
                    </p>
                  ) : null}
                  {report.visitId ? (
                    <div className="space-y-2">
                      <p className="text-sm font-medium">Evidencias de la visita vinculada</p>
                      <ReportVisitPhotos tenantId={tenant.id} visitId={report.visitId} />
                    </div>
                  ) : null}
                  {report.lines.length ? (
                    <details className="border-border border-t">
                      <summary className="text-primary cursor-pointer py-3 text-sm font-medium hover:underline">
                        Partidas del parte ({report.lines.length})
                      </summary>
                      <ul className="divide-border divide-y text-sm">
                        {report.lines.map((line) => (
                          <li
                            key={line.estimateLineId}
                            className="flex flex-wrap justify-between gap-2 py-2"
                          >
                            <span>{line.description}</span>
                            <span className="tabular-nums">
                              {line.previousPercent} % → {line.progressPercent} %
                            </span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </article>
              )
            })}
          </div>
        )}
      </section>

      {section === 'economia' ? (
        <section className="space-y-3" aria-label="Economía del proyecto">
          <h2 className="text-lg font-semibold">Economía</h2>
          <ProjectBillingPanel
            tenantId={tenant.id}
            estimate={estimate}
            workOrderId={overview.workOrderId}
            contractId={overview.contractId}
          />
          <ProjectExpensesPanel estimateId={estimate.id} />
        </section>
      ) : null}
      {section === 'historial' ? (
        <ProjectHistoryPanel
          key={`${tenant.id}:${estimate.id}`}
          tenantId={tenant.id}
          estimateId={estimate.id}
          people={teamLabelById}
        />
      ) : null}
    </div>
  )
}
