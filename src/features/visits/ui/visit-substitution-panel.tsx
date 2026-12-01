import { Button } from '@doscientos/ui'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { staffModuleQuery } from '@/features/product-modules'
import {
  staffAbsencesQuery,
  staffFunctionsQuery,
  staffSchedulesQuery,
} from '@/features/staff-schedules/application/staff-schedule-actions'
import { workTeamsQuery } from '@/features/work-teams/application/work-team-actions'
import { SelectField } from '@/shared/ui/form'

import type { TechnicianOption, VisitSummary } from '../application/visit-actions'
import { substitutionSlotsQuery } from '../application/visit-substitution-queries'
import {
  localDateTimeToInstant,
  substitutionPeriod,
  visitSubstitutions,
} from '../domain/visit-substitution'

type Props = {
  tenantId: string
  visit: VisitSummary
  technicians: TechnicianOption[]
  isNewVisit?: boolean
  localStart: string
  durationMinutes: number
  selectedId: string
  saving: boolean
  onChoose: (id: string) => void
}

export function VisitSubstitutionPanel(props: Props) {
  const [open, setOpen] = useState(false)
  const proposedStartAt = localDateTimeToInstant(props.localStart, props.visit.timezone)
  const validDuration =
    Number.isInteger(props.durationMinutes) &&
    props.durationMinutes >= 15 &&
    props.durationMinutes <= 720
  const proposedEndAt =
    proposedStartAt && validDuration
      ? new Date(Date.parse(proposedStartAt) + props.durationMinutes * 60_000).toISOString()
      : null
  const proposedVisit =
    proposedStartAt && proposedEndAt
      ? { ...props.visit, scheduled_start_at: proposedStartAt, scheduled_end_at: proposedEndAt }
      : null
  const period = proposedVisit ? substitutionPeriod(proposedVisit) : null
  return (
    <section aria-label="Comprobar disponibilidad" className="space-y-3 rounded-md border p-3">
      <Button
        size="sm"
        variant="outline"
        className="min-h-11"
        aria-expanded={open}
        onPress={() => setOpen(!open)}
      >
        {open ? 'Ocultar disponibilidad' : 'Comprobar disponibilidad'}
      </Button>
      {open ? (
        !proposedVisit ? (
          <p className="text-muted-foreground text-sm">
            Indica una fecha y duración válidas para comprobar la disponibilidad.
          </p>
        ) : !period ? (
          <p className="text-muted-foreground text-sm">
            Disponibilidad sin verificar. Comprueba la hora peninsular y evita cambios de hora.
          </p>
        ) : (
          <SubstitutionEntitlement {...props} period={period} proposedVisit={proposedVisit} />
        )
      ) : null}
    </section>
  )
}

type VerifiedPeriod = NonNullable<ReturnType<typeof substitutionPeriod>>
type AssessmentProps = Props & { period: VerifiedPeriod; proposedVisit: VisitSummary }

function SubstitutionEntitlement(props: AssessmentProps) {
  const entitlement = useQuery(staffModuleQuery(props.tenantId))
  if (entitlement.isError) return <CheckError onRetry={() => void entitlement.refetch()} />
  if (entitlement.isPending || entitlement.isFetching) return <Checking />
  if (!entitlement.data)
    return (
      <p className="text-muted-foreground text-sm">
        Las sugerencias requieren horarios y funciones del módulo Trabajadores.
      </p>
    )
  return <SubstitutionFunction {...props} />
}

function SubstitutionFunction(props: AssessmentProps) {
  const [functionId, setFunctionId] = useState('')
  const functions = useQuery(staffFunctionsQuery(props.tenantId))
  if (functions.isError) return <CheckError onRetry={() => void functions.refetch()} />
  if (functions.isPending || functions.isFetching) return <Checking />
  if (!functions.data.length)
    return (
      <p className="text-muted-foreground text-sm">
        Disponibilidad sin verificar. Configura las funciones del equipo para comprobar quién puede
        cubrir esta visita.
      </p>
    )
  const functionIsKnown = functions.data.some((item) => item.id === functionId)
  return (
    <>
      <SelectField
        label="Función requerida"
        value={functionIsKnown ? functionId : ''}
        options={[
          { value: '', label: 'Seleccionar función' },
          ...functions.data.map((item) => ({ value: item.id, label: item.name })),
        ]}
        onChange={setFunctionId}
      />
      {functionIsKnown ? (
        <SubstitutionMatches {...props} functionId={functionId} />
      ) : (
        <p className="text-muted-foreground text-sm">
          Indica la función que exige esta visita para comprobar quién puede cubrirla.
        </p>
      )}
    </>
  )
}

function SubstitutionMatches({
  tenantId,
  visit,
  proposedVisit,
  isNewVisit,
  technicians,
  period,
  functionId,
  onChoose,
  selectedId,
  saving,
}: AssessmentProps & { functionId: string }) {
  const [showAll, setShowAll] = useState(false)
  const absences = useQuery(staffAbsencesQuery(tenantId, period.from, period.to))
  const slots = useQuery(
    substitutionSlotsQuery(
      tenantId,
      visit,
      proposedVisit.scheduled_start_at,
      proposedVisit.scheduled_end_at,
      isNewVisit ?? false,
    ),
  )
  const schedules = useQuery(staffSchedulesQuery(tenantId))
  const teams = useQuery(workTeamsQuery(tenantId))
  const requests = [absences, slots, schedules, teams]
  if (requests.some((request) => request.isError))
    return (
      <CheckError
        onRetry={() => {
          for (const request of requests) void request.refetch()
        }}
      />
    )
  if (
    !absences.isSuccess ||
    !slots.isSuccess ||
    !schedules.isSuccess ||
    !teams.isSuccess ||
    requests.some((request) => request.isFetching)
  )
    return <Checking />

  const result = visitSubstitutions({
    visit,
    proposedVisit,
    isNewVisit: isNewVisit ?? false,
    functionId,
    technicians,
    schedules: schedules.data,
    absences: absences.data,
    teams: teams.data,
    slots: slots.data,
  })
  if (!result.verified)
    return (
      <p className="text-muted-foreground text-sm">
        Disponibilidad sin verificar. Puede que la visita, su ausencia o los equipos hayan cambiado.
        Cierra y vuelve a abrir la visita para revisarla.
      </p>
    )
  return (
    <div className="space-y-2" aria-live="polite">
      {result.candidates.length ? (
        <>
          <p className="text-sm font-medium">Disponibles para esta franja</p>
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {(showAll ? result.candidates : result.candidates.slice(0, 4)).map((candidate) => {
              const nearbyVisit = result.assessments.find(
                ({ technician }) => technician.id === candidate.id,
              )?.nearbyVisit
              return (
                <li key={candidate.id} className="min-w-0">
                  <Button
                    size="sm"
                    variant={candidate.id === selectedId ? 'default' : 'outline'}
                    className="h-auto min-h-11 w-full justify-start text-left break-words whitespace-normal"
                    aria-pressed={candidate.id === selectedId}
                    isDisabled={saving}
                    onPress={() => onChoose(candidate.id)}
                  >
                    {candidate.label}
                  </Button>
                  {nearbyVisit ? (
                    <p className="text-muted-foreground px-1 pt-1 text-xs">
                      Otra visita próxima: {nearbyVisitLabel(nearbyVisit, visit.timezone)}
                    </p>
                  ) : null}
                </li>
              )
            })}
          </ul>
          {result.candidates.length > 4 ? (
            <Button
              size="sm"
              variant="ghost"
              className="min-h-11"
              aria-expanded={showAll}
              onPress={() => setShowAll(!showAll)}
            >
              {showAll ? 'Ver menos' : `Ver ${result.candidates.length - 4} más`}
            </Button>
          ) : null}
        </>
      ) : (
        <p className="text-muted-foreground text-sm">
          No hay técnicos con disponibilidad confirmada para esta franja.
        </p>
      )}
      {result.assessments.some(({ issues }) => issues.length > 0) ? (
        <details className="text-sm">
          <summary className="min-h-11 cursor-pointer py-2">
            Ver conflictos y disponibilidad pendiente (
            {result.assessments.filter(({ issues }) => issues.length > 0).length})
          </summary>
          <ul className="space-y-2 pl-4">
            {result.assessments
              .filter(({ issues }) => issues.length > 0)
              .map(({ technician, issues, nearbyVisit }) => (
                <li key={technician.id}>
                  <p className="font-medium">{technician.label}</p>
                  <p className="text-muted-foreground">
                    {issues.map((issue) => issueLabels[issue]).join(' · ')}
                  </p>
                  {nearbyVisit ? (
                    <p className="text-muted-foreground">
                      {issues.includes('conflict')
                        ? 'Visita en esa franja: '
                        : 'Otra visita próxima: '}
                      {nearbyVisitLabel(nearbyVisit, visit.timezone)}
                    </p>
                  ) : null}
                </li>
              ))}
          </ul>
        </details>
      ) : null}
      <p className="text-muted-foreground text-xs">
        Comprobación orientativa según turnos, vacaciones y visitas registradas; no optimiza rutas
        ni tiempos de desplazamiento. El cambio se guarda al confirmar con un motivo.
      </p>
      {result.unknown > 0 ? (
        <p className="text-muted-foreground text-sm">
          Disponibilidad sin verificar: {result.unknown}{' '}
          {result.unknown === 1
            ? 'persona sin horario comprobable'
            : 'personas sin horario comprobable'}
          .
        </p>
      ) : null}
    </div>
  )
}

const issueLabels = {
  conflict: 'Solapa con otra visita',
  absence: 'Vacaciones o ausencia aprobada',
  'outside-hours': 'Fuera de su horario',
  'team-mismatch': 'No pertenece al equipo requerido',
  'function-mismatch': 'No tiene la función seleccionada',
  unknown: 'Horario sin configurar o no verificable',
} as const

function nearbyVisitLabel(
  nearby: { title: string; startsAt: string; location: string },
  timezone: string,
) {
  const time = new Intl.DateTimeFormat('es-ES', {
    timeZone: timezone,
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(nearby.startsAt))
  return [time, nearby.title, nearby.location].filter(Boolean).join(' · ')
}

function Checking() {
  return <output className="text-muted-foreground text-sm">Comprobando disponibilidad…</output>
}

function CheckError({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="space-y-1.5">
      <p className="text-muted-foreground text-sm">No se pudo comprobar la disponibilidad.</p>
      <Button size="sm" variant="outline" className="min-h-11" onPress={onRetry}>
        Reintentar comprobación
      </Button>
    </div>
  )
}
