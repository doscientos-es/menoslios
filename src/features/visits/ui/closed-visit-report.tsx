import { Button } from '@doscientos/ui'
import { useQuery } from '@tanstack/react-query'

import {
  loadClosedVisitReport,
  loadClosedVisitReportVersion,
} from '../application/visit-report-actions'
import { closedVisitDurations, formatVisitDuration } from '../domain/closed-visit-timing'
import { checklistStatusLabel } from '../domain/pending-reasons'

const activityLabels: Record<string, string> = {
  labor: 'Tiempo',
  travel: 'Desplazamiento',
  material: 'Material',
  spare: 'Repuesto',
  product: 'Producto',
  corrective_action: 'Acción correctora',
}

export function ClosedVisitReport({
  tenantId,
  visitId,
  versionId,
  showOfficeTiming = false,
}: {
  tenantId: string
  visitId: string
  versionId?: string
  showOfficeTiming?: boolean
}) {
  const closed = useQuery({
    queryKey: versionId
      ? ['closed-visit-report-version', tenantId, visitId, versionId]
      : ['closed-visit-report', tenantId, visitId],
    queryFn: () =>
      versionId
        ? loadClosedVisitReportVersion(tenantId, visitId, versionId)
        : loadClosedVisitReport(tenantId, visitId),
  })
  if (closed.isPending) return <p>Cargando versión cerrada del parte…</p>
  if (closed.isError) {
    return (
      <div className="space-y-2">
        <p role="alert" className="text-destructive">
          No se pudo consultar la versión cerrada del parte.
        </p>
        <Button variant="outline" className="min-h-11" onPress={() => void closed.refetch()}>
          Reintentar consulta
        </Button>
      </div>
    )
  }
  if (!closed.data) return <p>No hay una versión cerrada disponible para esta visita.</p>
  const { snapshot, version, closed_at: closedAt } = closed.data
  const durations = showOfficeTiming ? closedVisitDurations(snapshot.visit, closedAt) : null
  return (
    <section className="border-primary/30 bg-primary/5 space-y-3 rounded-lg border p-4 text-sm">
      <div>
        <h3 className="font-semibold">Parte cerrado · versión {version}</h3>
        <p className="text-muted-foreground">
          {snapshot.client.name} · Cerrado el {new Date(closedAt).toLocaleString('es-ES')}
        </p>
        {snapshot.location ? (
          <p>
            {snapshot.location.name} · {snapshot.location.address}
          </p>
        ) : null}
      </div>
      {showOfficeTiming ? (
        <div className="border-border bg-card space-y-2 rounded-md border p-3">
          <h4 className="font-medium">Duración de la visita</h4>
          {durations ? (
            <>
              <dl className="flex flex-wrap gap-x-6 gap-y-2">
                <div>
                  <dt className="text-muted-foreground">Prevista</dt>
                  <dd className="font-semibold tabular-nums">
                    {formatVisitDuration(durations.planned)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Real registrada</dt>
                  <dd className="font-semibold tabular-nums">
                    {formatVisitDuration(durations.actual)}
                  </dd>
                </div>
              </dl>
              <p className="text-muted-foreground text-xs">
                Tiempo entre inicio y cierre, no horas trabajadas. Duraciones redondeadas al minuto.
              </p>
            </>
          ) : (
            <p className="text-muted-foreground">
              No hay horarios completos y válidos para comparar.
            </p>
          )}
        </div>
      ) : null}
      <p className="whitespace-pre-line">
        {snapshot.report.data.notes || 'Sin notas de intervención'}
      </p>
      {snapshot.report.data.recommendations ? (
        <div>
          <h4 className="font-medium">Recomendaciones</h4>
          <p className="whitespace-pre-line">{snapshot.report.data.recommendations}</p>
        </div>
      ) : null}
      {snapshot.report.data.next_actions ? (
        <div>
          <h4 className="font-medium">Próximas actuaciones</h4>
          <p className="whitespace-pre-line">{snapshot.report.data.next_actions}</p>
        </div>
      ) : null}
      {snapshot.report.data.checklist.length ? (
        <div>
          <h4 className="font-medium">Comprobaciones</h4>
          <ul className="list-inside list-disc">
            {snapshot.report.data.checklist.map((item) => (
              <li key={item.id}>
                {checklistStatusLabel(item)}: {item.label}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {snapshot.tasks.length ? (
        <div>
          <h4 className="font-medium">Tareas del trabajo</h4>
          <ul className="list-inside list-disc">
            {snapshot.tasks.map((task) => (
              <li key={task.id}>
                {task.phase} · {task.title} · {task.status}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {snapshot.activities.length ? (
        <div>
          <h4 className="font-medium">Actividad y consumos</h4>
          <ul className="list-inside list-disc">
            {snapshot.activities.map((entry) => (
              <li key={entry.id}>
                {activityLabels[entry.kind] ?? entry.kind}: {entry.description} · {entry.quantity}{' '}
                {entry.unit}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {snapshot.incidents.length ? (
        <div>
          <h4 className="font-medium">Incidencias registradas</h4>
          <ul className="list-inside list-disc">
            {snapshot.incidents.map((incident) => (
              <li key={incident.id}>
                {incident.title} · {incident.status}
                {incident.resolution ? ` · ${incident.resolution}` : ''}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="text-muted-foreground text-xs">
        Esta versión conserva los datos disponibles al completar la visita.
      </p>
    </section>
  )
}
