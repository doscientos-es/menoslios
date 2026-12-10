import { Badge, Card, CardContent, CardHeader, CardTitle } from '@doscientos/ui'
import { ClipboardTextIcon } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearch } from '@tanstack/react-router'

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
import { projectProgressPercent, projectStatusLabel } from '../domain/project-progress'
import { ProjectBillingPanel } from './project-billing-panel'
import { ProjectExpensesPanel } from './project-expenses-panel'
import { ProjectHistoryPanel } from './project-history-panel'
import { ProjectNavigation } from './project-navigation'
import { ProjectProgressReportForm } from './project-progress-report-form'

function dateLabel(value: string | null | undefined) {
  if (!value) return 'Sin fecha'
  return new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' }).format(
    new Date(`${value.slice(0, 10)}T12:00:00`),
  )
}

function statusVariant(status: string) {
  if (status === 'completed') return statusVariantOf('completed')
  if (status === 'canceled') return statusVariantOf('canceled')
  if (status === 'in_progress' || status === 'planned') return statusVariantOf('inProgress')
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
  const { seccion } = useSearch({ from: '/proyectos/$estimateId' })
  const section = seccion ?? 'resumen'
  const query = useQuery(projectQuery(tenant.id, estimateId))
  const people = useQuery({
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
  const financialBasis = overview.destination === 'contract' ? 'periods' : 'finite'

  return (
    <div className="min-w-0 space-y-5">
      <nav
        aria-label="Ruta de proyectos"
        className="text-muted-foreground flex flex-wrap gap-2 text-sm"
      >
        <Link to="/proyectos" className="hover:text-foreground">
          Proyectos
        </Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page" className="text-foreground">
          {estimate.title}
        </span>
      </nav>
      <WorkspacePageHeading
        title={estimate.title}
        actions={
          <Link to="/proyectos" className="text-primary text-sm font-medium underline">
            Volver a proyectos
          </Link>
        }
      />
      <WorkspacePageTabs>
        <ProjectNavigation estimateId={estimate.id} section={section} />
      </WorkspacePageTabs>
      <p className="text-muted-foreground max-w-2xl text-sm">
        {client?.name ?? overview.clientName} · Presupuesto {estimate.number} · aceptado
      </p>

      {section === 'resumen' ? (
        <section className="grid gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(18rem,0.7fr)]">
          <Card>
            <CardHeader>
              <CardTitle>Resumen</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium">{client?.name ?? overview.clientName}</p>
                  <p className="text-muted-foreground text-sm">
                    {client?.address || overview.clientAddress || 'Sin ubicación registrada'}
                  </p>
                </div>
                <Badge variant={statusVariant(overview.status)}>
                  {projectStatusLabel(overview.status)}
                </Badge>
              </div>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground">Presupuesto de origen</dt>
                  <dd className="font-medium">
                    <Link
                      to="/presupuestos/$estimateId"
                      params={{ estimateId: estimate.id }}
                      className="text-primary underline"
                    >
                      {estimate.number} · aceptado
                    </Link>
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Responsable</dt>
                  <dd className="font-medium">
                    {assignedPerson ??
                      (assignedUserId ? 'Responsable asignado' : 'Pendiente de asignar')}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Inicio previsto</dt>
                  <dd className="font-medium">
                    {dateLabel(
                      overview.destination === 'contract'
                        ? overview.contractStartsOn
                        : overview.plannedStartAt,
                    )}
                    {overview.actualStartAt ? ` · Real ${dateLabel(overview.actualStartAt)}` : ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Fin previsto</dt>
                  <dd className="font-medium">
                    {dateLabel(
                      overview.destination === 'contract'
                        ? overview.contractEndsOn
                        : overview.plannedEndAt,
                    )}
                    {overview.actualEndAt ? ` · Real ${dateLabel(overview.actualEndAt)}` : ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Importe aceptado sin IVA</dt>
                  <dd className="font-medium tabular-nums">{formatEuros(totals.subtotalCents)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Avance del proyecto</dt>
                  <dd className="font-medium">
                    {financialBasis === 'periods'
                      ? 'Por periodo o visitas; sin porcentaje global'
                      : overallProgress === null
                        ? 'Sin partidas para calcular el avance'
                        : `${overallProgress.toLocaleString('es-ES')} %`}
                  </dd>
                </div>
              </dl>
              <div className="flex flex-wrap gap-3 border-t pt-4">
                {overview.workOrderId ? (
                  <Link
                    to="/trabajos/$workOrderId"
                    params={{ workOrderId: overview.workOrderId }}
                    className="text-primary text-sm font-medium underline"
                  >
                    Abrir trabajo y planificación
                  </Link>
                ) : null}
                {overview.contractId ? (
                  <Link
                    to="/contratos/$contractId"
                    params={{ contractId: overview.contractId }}
                    className="text-primary text-sm font-medium underline"
                  >
                    Abrir contrato y visitas
                  </Link>
                ) : null}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Partidas y avance</CardTitle>
            </CardHeader>
            <CardContent>
              {estimate.lines.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  El presupuesto aceptado no contiene partidas.
                </p>
              ) : (
                <div className="space-y-3">
                  {estimate.lines.map((line) => {
                    const progress = latestProgress.get(line.id) ?? 0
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
                            {progress} %
                          </span>
                        </div>
                        <div className="bg-muted mt-2 h-1.5 overflow-hidden rounded-full">
                          <div className="bg-primary h-full" style={{ width: `${progress}%` }} />
                        </div>
                        <p className="text-muted-foreground mt-1 text-xs">
                          Último cambio{' '}
                          {confirmed ? dateLabel(confirmed.reportDate) : 'Sin partes confirmados'}
                          {latestLine?.correctionReason
                            ? ` · Corrección: ${latestLine.correctionReason}`
                            : ''}
                        </p>
                      </div>
                    )
                  })}
                  {confirmed?.lines.some((line) => line.previousPercent !== line.progressPercent) &&
                  overview.status !== 'completed' &&
                  overallProgress === 100 &&
                  overview.workOrderId ? (
                    <Link
                      to="/trabajos/$workOrderId"
                      params={{ workOrderId: overview.workOrderId }}
                      className="text-primary inline-block text-sm font-medium underline"
                    >
                      Revisar y finalizar el trabajo
                    </Link>
                  ) : null}
                </div>
              )}
            </CardContent>
          </Card>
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
          <div className="space-y-3">
            {reports.map((report) => {
              const person = teamLabelById.get(report.actorId) ?? 'Persona del equipo'
              return (
                <Card key={report.id}>
                  <CardContent className="space-y-3 p-4">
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
                    ) : null}
                  </CardContent>
                </Card>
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
