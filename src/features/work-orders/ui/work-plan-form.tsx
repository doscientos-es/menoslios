import {
  Button,
  Card,
  CardContent,
  DateRangePicker,
  SegmentedControl,
  SegmentedControlItem,
  toast,
} from '@doscientos/ui'
import { CalendarBlankIcon, ClockIcon, UserCircleIcon } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { useSession } from '@/features/auth'
import { formatWorkPlanningHints, type WorkPlanningHints } from '@/shared/domain/mcp-work-review'
import { SelectField, TextField, TextareaField } from '@/shared/ui/form'

import {
  loadWorkMemberOptions,
  updateWorkOrderPlan,
  type WorkOrder,
} from '../application/work-order-actions'
import { workPlanDates, type WorkPlanDates, writeWorkPlanDates } from '../domain/work-plan-dates'

const planningDate = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeZone: 'UTC' })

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
  const members = useQuery({
    queryKey: ['work-member-options', tenantId],
    queryFn: () => loadWorkMemberOptions(tenantId),
  })
  const [responsibleId, setResponsibleId] = useState(order.responsible_user_id ?? '')
  const initialDates = workPlanDates(order)
  const [dates, setDates] = useState(initialDates)
  const [description, setDescription] = useState(order.description)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const operationId = useRef(crypto.randomUUID())
  const dirty =
    responsibleId !== (order.responsible_user_id ?? '') ||
    JSON.stringify(dates) !== JSON.stringify(initialDates) ||
    description !== order.description
  const schedule = writeWorkPlanDates(dates)
  const dateError = typeof schedule === 'string' ? schedule : ''
  const optionsReady = responsibleId === (order.responsible_user_id ?? '') || members.isSuccess
  const reviewHint = formatWorkPlanningHints(mcpHints)
  const civilSchedule = writeWorkPlanDates({ ...dates, allDay: true })
  const period =
    typeof civilSchedule !== 'string' && civilSchedule.plannedStartAt
      ? planningDate.formatRange(
          new Date(dates.start + 'T12:00:00Z'),
          new Date((dates.mode === 'range' ? dates.end : dates.start) + 'T12:00:00Z'),
        )
      : null

  function reset() {
    setResponsibleId(order.responsible_user_id ?? '')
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
        // This form does not edit the existing team assignment.
        workTeamId: order.work_team_id,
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
    <Card className="gap-0 py-0">
      <CardContent className="p-0">
        {reviewHint ? (
          <p className="border-border bg-muted/40 border-b px-4 py-3 text-sm sm:px-6">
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
          <fieldset disabled={saving} className="min-w-0">
            <div className="grid min-w-0 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
              <section
                aria-label="Fechas y horario"
                className="border-border bg-muted/30 min-w-0 space-y-4 border-b p-4 sm:p-6 lg:border-r lg:border-b-0"
              >
                <div className="flex items-start gap-3">
                  <span className="bg-primary/10 text-primary grid size-9 shrink-0 place-items-center rounded-lg">
                    <CalendarBlankIcon size={20} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="font-semibold">Fechas y horario</h2>
                    <p className="text-muted-foreground text-sm">
                      {period ?? 'Sin fechas definidas'}
                    </p>
                  </div>
                </div>
                <SegmentedControl
                  aria-label="Tipo de planificación"
                  value={dates.mode}
                  onChange={(mode) => {
                    if (mode === 'day' || mode === 'range')
                      changeDates({ mode, end: mode === 'day' ? '' : dates.end })
                  }}
                  isDisabled={saving}
                >
                  <SegmentedControlItem value="day">Un día</SegmentedControlItem>
                  <SegmentedControlItem value="range">Varios días</SegmentedControlItem>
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
                <div className="border-border bg-background space-y-2 rounded-lg border px-3 py-2">
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
                    <ClockIcon size={17} className="text-muted-foreground" aria-hidden="true" />
                    <span className="flex-1">Indicar horario</span>
                    <input
                      type="checkbox"
                      checked={!dates.allDay}
                      className="accent-primary size-4 shrink-0"
                      onChange={(event) => changeDates({ allDay: !event.target.checked })}
                    />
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
                {dateError ? (
                  <p role="alert" className="text-destructive text-sm">
                    {dateError}
                  </p>
                ) : null}
              </section>
              <section aria-label="Responsable y notas" className="min-w-0 space-y-4 p-4 sm:p-6">
                <div className="flex items-center gap-3">
                  <span className="bg-primary/10 text-primary grid size-9 shrink-0 place-items-center rounded-lg">
                    <UserCircleIcon size={20} aria-hidden="true" />
                  </span>
                  <h2 className="font-semibold">Responsable y notas</h2>
                </div>
                {!members.isSuccess && !members.isError ? (
                  <output className="text-muted-foreground text-sm">Cargando personas…</output>
                ) : null}
                {members.isError ? (
                  <div role="alert" className="space-y-2 text-sm">
                    <p className="text-destructive">
                      No se pudieron cargar las personas: {members.error.message}
                    </p>
                    <Button type="button" variant="outline" onPress={() => void members.refetch()}>
                      Reintentar personas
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
                <TextareaField
                  label="Notas operativas"
                  value={description}
                  onChange={(value) => {
                    setDescription(value)
                    changed()
                  }}
                  placeholder="Preparación y detalles de ejecución"
                  maxLength={4000}
                  className="[&_textarea]:min-h-24"
                />
              </section>
            </div>
            {error ? (
              <p role="alert" className="text-destructive px-4 pb-3 text-sm sm:px-6">
                No se pudo guardar la planificación: {error}
              </p>
            ) : null}
            <div className="border-border bg-muted/30 flex flex-wrap items-center justify-between gap-3 rounded-b-xl border-t px-4 py-3 sm:px-6">
              <output aria-live="polite" className="text-muted-foreground text-xs">
                {dirty ? 'Tienes cambios sin guardar' : 'Sin cambios pendientes'}
              </output>
              <div className="flex w-full flex-wrap gap-2 sm:w-auto max-sm:[&>button]:w-full">
                {dirty ? (
                  <Button type="button" variant="outline" isDisabled={saving} onPress={reset}>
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
