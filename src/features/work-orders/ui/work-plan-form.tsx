import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DateRangePicker,
  SegmentedControl,
  SegmentedControlItem,
  toast,
} from '@doscientos/ui'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'

import { can, useSession } from '@/features/auth'
import { assignableWorkTeams, workTeamLabel, workTeamsQuery } from '@/features/work-teams'
import { formatWorkPlanningHints, type WorkPlanningHints } from '@/shared/domain/mcp-work-review'
import { SelectField, TextField, TextareaField } from '@/shared/ui/form'

import {
  loadWorkMemberOptions,
  updateWorkOrderPlan,
  type WorkOrder,
} from '../application/work-order-actions'
import { workPlanDates, type WorkPlanDates, writeWorkPlanDates } from '../domain/work-plan-dates'

export function WorkPlanForm({
  tenantId,
  order,
  onSaved,
  mcpHints,
}: {
  tenantId: string
  order: WorkOrder
  onSaved: () => Promise<void>
  mcpHints?: WorkPlanningHints
}) {
  const session = useSession()
  const teams = useQuery(workTeamsQuery(tenantId))
  const members = useQuery({
    queryKey: ['work-member-options', tenantId],
    queryFn: () => loadWorkMemberOptions(tenantId),
  })
  const [responsibleId, setResponsibleId] = useState(order.responsible_user_id ?? '')
  const [workTeamId, setWorkTeamId] = useState(order.work_team_id ?? '')
  const initialDates = workPlanDates(order)
  const [dates, setDates] = useState(initialDates)
  const [description, setDescription] = useState(order.description)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const operationId = useRef(crypto.randomUUID())
  const dirty =
    responsibleId !== (order.responsible_user_id ?? '') ||
    workTeamId !== (order.work_team_id ?? '') ||
    JSON.stringify(dates) !== JSON.stringify(initialDates) ||
    description !== order.description
  const schedule = writeWorkPlanDates(dates)
  const dateError = typeof schedule === 'string' ? schedule : ''
  const optionsReady =
    (responsibleId === (order.responsible_user_id ?? '') || members.isSuccess) &&
    (workTeamId === (order.work_team_id ?? '') || teams.isSuccess)
  const reviewHint = formatWorkPlanningHints(mcpHints)

  function reset() {
    setResponsibleId(order.responsible_user_id ?? '')
    setWorkTeamId(order.work_team_id ?? '')
    setDates(initialDates)
    setDescription(order.description)
    setError('')
    changed()
  }

  function changed() {
    operationId.current = crypto.randomUUID()
  }

  function changeDates(patch: Partial<WorkPlanDates>) {
    setDates((previous) => ({ ...previous, ...patch }))
    changed()
  }

  async function save() {
    if (saving || !dirty || !optionsReady || typeof schedule === 'string') return
    setSaving(true)
    setError('')
    try {
      await updateWorkOrderPlan({
        tenantId,
        workOrder: order,
        responsibleUserId: responsibleId || null,
        workTeamId: workTeamId || null,
        ...schedule,
        description,
        operationId: operationId.current,
      })
      await onSaved()
      toast.success('Planificación guardada')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Inténtalo de nuevo.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Fechas y asignación</CardTitle>
        <CardDescription>
          Reserva fechas aunque todavía no tengas equipo ni horario.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {reviewHint ? (
          <p className="border-border rounded-lg border p-3 text-sm">
            Sugerencia del mensaje: {reviewHint}. Comprueba los datos antes de guardar la
            planificación.
          </p>
        ) : null}
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
          aria-busy={saving}
        >
          <fieldset disabled={saving} className="grid min-w-0 gap-4 sm:grid-cols-2">
            <div className="space-y-3 sm:col-span-2">
              <SegmentedControl
                aria-label="Tipo de planificación"
                value={dates.mode}
                onChange={(mode) => {
                  if (mode === 'day' || mode === 'range')
                    changeDates({ mode, end: mode === 'day' ? '' : dates.end })
                }}
                isDisabled={saving}
              >
                <SegmentedControlItem value="day">Fecha de inicio</SegmentedControlItem>
                <SegmentedControlItem value="range">Rango de fechas</SegmentedControlItem>
              </SegmentedControl>
              <DateRangePicker
                label={dates.mode === 'day' ? 'Fecha de inicio' : 'Fechas previstas'}
                start={dates.start}
                end={dates.mode === 'day' ? dates.start : dates.end}
                onChange={(start, end) =>
                  changeDates({ start, end: dates.mode === 'range' ? end : '' })
                }
                locale="es-ES"
                selectionMode={dates.mode}
                monthYearSelect
                presetKeys={dates.mode === 'day' ? ['today'] : ['today', 'thisWeek', 'nextWeek']}
                clearable
                isDisabled={saving}
                labels={{
                  empty: dates.mode === 'day' ? 'Selecciona un día' : 'Selecciona un rango',
                }}
              />
              <label className="inline-flex min-h-11 items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={!dates.allDay}
                  onChange={(event) => changeDates({ allDay: !event.target.checked })}
                />
                Indicar horario
              </label>
              {dates.allDay ? (
                <p className="text-muted-foreground text-sm">
                  Aparecerá como día completo en el calendario, sin crear visitas.
                </p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField
                    label="Hora de inicio"
                    type="time"
                    value={dates.startTime}
                    onChange={(startTime) => changeDates({ startTime })}
                    placeholder="Hora de inicio"
                  />
                  {dates.mode === 'range' ? (
                    <TextField
                      label="Hora de fin"
                      type="time"
                      value={dates.endTime}
                      onChange={(endTime) => changeDates({ endTime })}
                      placeholder="Hora de fin"
                    />
                  ) : null}
                </div>
              )}
            </div>
            {(!members.isSuccess || !teams.isSuccess) && !members.isError && !teams.isError ? (
              <output className="text-muted-foreground text-sm sm:col-span-2">
                Cargando personas y equipos…
              </output>
            ) : null}
            {members.isError ? (
              <div role="alert" className="space-y-2 text-sm sm:col-span-2">
                <p className="text-destructive">
                  No se pudieron cargar las personas: {members.error.message}
                </p>
                <Button variant="outline" onPress={() => void members.refetch()}>
                  Reintentar personas
                </Button>
              </div>
            ) : null}
            {teams.isError ? (
              <div role="alert" className="text-destructive space-y-2 text-sm sm:col-span-2">
                <p>{teams.error.message}</p>
                <Button variant="outline" onPress={() => void teams.refetch()}>
                  Reintentar equipos
                </Button>
              </div>
            ) : null}
            <div className="space-y-2">
              <SelectField
                label="Responsable"
                isDisabled={saving || !members.isSuccess}
                value={responsibleId}
                options={[
                  { value: '', label: 'Sin asignar' },
                  ...(members.data ?? []).map((member) => ({
                    value: member.id,
                    label: member.label,
                  })),
                ]}
                onChange={(value) => {
                  setResponsibleId(value)
                  changed()
                }}
              />
              {session?.tenantId === tenantId &&
              session.userId &&
              members.data?.some((member) => member.id === session.userId) &&
              responsibleId !== session.userId ? (
                <Button
                  type="button"
                  variant="outline"
                  isDisabled={saving || !members.isSuccess}
                  onPress={() => {
                    setResponsibleId(session.userId)
                    changed()
                  }}
                >
                  Asignarme como responsable
                </Button>
              ) : null}
            </div>
            <div className="space-y-2">
              <SelectField
                label="Equipo de trabajo"
                isDisabled={saving || !teams.isSuccess}
                value={workTeamId}
                options={[
                  { value: '', label: 'Sin equipo asignado' },
                  ...assignableWorkTeams(teams.data ?? [], order.work_team_id).map((team) => ({
                    value: team.id,
                    label: workTeamLabel(team),
                  })),
                ]}
                onChange={(value) => {
                  setWorkTeamId(value)
                  changed()
                }}
              />
              <p className="text-muted-foreground text-xs">
                El responsable coordina el trabajo. Asignar un equipo no crea visitas ni cambia
                permisos.
              </p>
              {can(session?.role, 'team:manage') ? (
                <Link
                  to="/trabajadores"
                  search={{ vista: 'equipos' }}
                  className="text-primary text-xs underline"
                >
                  Gestionar equipos
                </Link>
              ) : null}
            </div>
            {dateError ? (
              <p role="alert" className="text-destructive text-sm sm:col-span-2">
                {dateError}
              </p>
            ) : null}
            <TextareaField
              label="Notas operativas"
              value={description}
              onChange={(value) => {
                setDescription(value)
                changed()
              }}
              placeholder="Preparación y detalles de ejecución"
              maxLength={4000}
              className="sm:col-span-2"
            />
            {error ? (
              <p role="alert" className="text-destructive text-sm sm:col-span-2">
                No se pudo guardar la planificación: {error}
              </p>
            ) : null}
            <div className="border-border flex flex-wrap items-center justify-between gap-3 border-t pt-4 sm:col-span-2">
              <output aria-live="polite" className="text-muted-foreground text-xs">
                {dirty ? 'Tienes cambios sin guardar' : 'Sin cambios pendientes'}
              </output>
              <div className="flex flex-wrap gap-2">
                {dirty ? (
                  <Button variant="outline" isDisabled={saving} onPress={reset}>
                    Restablecer
                  </Button>
                ) : null}
                <Button
                  type="submit"
                  isDisabled={saving || !dirty || !optionsReady || Boolean(dateError)}
                >
                  {saving ? 'Guardando…' : 'Guardar planificación'}
                </Button>
              </div>
            </div>
          </fieldset>
        </form>
      </CardContent>
    </Card>
  )
}
