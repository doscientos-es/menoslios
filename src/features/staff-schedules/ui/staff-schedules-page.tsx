import { Button } from '@doscientos/ui'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { useSession } from '@/features/auth'
import { teamQuery } from '@/features/settings/application/team-actions'
import { workTeamsQuery } from '@/features/work-teams'
import { resolveCalendarColor } from '@/shared/domain/calendar-color'
import { calendarDate, dateValue } from '@/shared/lib/date-range'
import {
  calendarTime,
  calendarVisibleRange,
  type EventCalendarView,
} from '@/shared/lib/event-calendar'
import { CalendarDetailsDialog } from '@/shared/ui/calendar-details-dialog'
import { CalendarToolbar } from '@/shared/ui/calendar-toolbar'
import { EventCalendar } from '@/shared/ui/event-calendar'
import { WorkerLoading, WorkerState } from '@/shared/ui/worker-state'
import { WorkspacePageHeading } from '@/shared/ui/workspace-page-chrome'

import {
  staffAbsencesQuery,
  staffCalendarColorsQuery,
  staffFunctionsQuery,
  staffSchedulesQuery,
} from '../application/staff-schedule-actions'
import { scheduleOccurrences, type StaffPerson } from '../domain/staff-schedule'
import {
  defaultStaffSelection,
  selectedStaffIds,
  type StaffSelection,
} from '../domain/staff-selection'
import { StaffPeopleFilterPopover } from './staff-people-filter-popover'
import { StaffScheduleEditor } from './staff-schedule-editor'

type ScheduleContext = {
  personal?: boolean | undefined
  memberIds?: string[] | undefined
  title?: string | undefined
  initialDate?: string | undefined
  embedded?: boolean | undefined
}

export function StaffSchedulesPage(props: ScheduleContext) {
  const session = useSession()
  if (!session?.tenantId || !session.userId) return <p>Selecciona una empresa.</p>
  return (
    <ScheduleView
      key={`${session.tenantId}:${session.userId}`}
      tenantId={session.tenantId}
      userId={session.userId}
      name={session.fullName || session.email || 'Mi horario'}
      admin={session.role === 'admin' && !props.personal}
      {...props}
    />
  )
}

function ScheduleView({
  tenantId,
  userId,
  name,
  admin,
  memberIds: scopeIds,
  title,
  initialDate,
  embedded,
}: {
  tenantId: string
  userId: string
  name: string
  admin: boolean
} & ScheduleContext) {
  const [date, setDate] = useState(() => (initialDate ? calendarDate(initialDate) : new Date()))
  const [view, setView] = useState<EventCalendarView>('week')
  const [selection, setSelected] = useState<StaffSelection | undefined>(undefined)
  const [functionFilter, setFunctionFilter] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [itemId, setItemId] = useState<string | null>(null)
  const [pdfError, setPdfError] = useState('')
  const [exporting, setExporting] = useState(false)
  const { from, to } = calendarVisibleRange(date, view)
  const scheduleOptions = staffSchedulesQuery(tenantId)
  const functionOptions = staffFunctionsQuery(tenantId)
  const absenceOptions = staffAbsencesQuery(tenantId, from, to)
  const schedules = useQuery({
    ...scheduleOptions,
    queryKey: [...scheduleOptions.queryKey, userId],
  })
  const functions = useQuery({
    ...functionOptions,
    queryKey: [...functionOptions.queryKey, userId],
  })
  const absences = useQuery({ ...absenceOptions, queryKey: [...absenceOptions.queryKey, userId] })
  const team = useQuery({ ...teamQuery(tenantId), enabled: admin })
  const workTeams = useQuery({ ...workTeamsQuery(tenantId), enabled: admin })
  const colors = useQuery({
    ...staffCalendarColorsQuery(tenantId),
    queryKey: ['staff-calendar-colors', tenantId, userId],
  })
  const colorsByUser = new Map((colors.data ?? []).map((row) => [row.user_id, row.calendar_color]))
  const loading =
    schedules.isPending ||
    functions.isPending ||
    absences.isPending ||
    colors.isPending ||
    (admin && (team.isPending || workTeams.isPending))
  const failed =
    schedules.isError ||
    functions.isError ||
    absences.isError ||
    (admin && (team.isError || workTeams.isError))
  const schedulesByUser = new Map(schedules.data?.map((schedule) => [schedule.userId, schedule]))
  const people: StaffPerson[] = (
    admin
      ? (team.data ?? []).map((member) => ({
          userId: member.userId,
          name: member.fullName || member.email,
          email: member.email,
        }))
      : [{ userId, name }]
  )
    .filter((person) => !scopeIds || scopeIds.includes(person.userId))
    .map((person) => ({
      ...person,
      schedule: schedulesByUser.get(person.userId) ?? null,
    }))
  const memberIds = new Set(people.map((person) => person.userId))
  const availableTeams = (workTeams.data ?? [])
    .filter((group) => !group.archived)
    .map((group) => ({ ...group, memberIds: group.memberIds.filter((id) => memberIds.has(id)) }))
    .filter((group) => group.memberIds.length > 0)
  const selected = selection ?? defaultStaffSelection(people, scopeIds !== undefined)
  const selectedIds = selectedStaffIds(people, availableTeams, selected)
  const visible = people.filter(
    (person) =>
      (!admin || selectedIds.has(person.userId)) &&
      (!functionFilter || person.schedule?.functionIds.includes(functionFilter)),
  )
  const occurrences = scheduleOccurrences(visible, absences.data ?? [], date, view)
  const selectedItem = occurrences.find((item) => item.id === itemId)
  const editing = people.find((person) => person.userId === editingId)
  const events = occurrences.map((item) => ({
    id: item.id,
    title: item.name,
    start: item.start,
    end: item.end,
    color: resolveCalendarColor(item.userId, colorsByUser.get(item.userId)),
  }))

  async function download() {
    setExporting(true)
    setPdfError('')
    try {
      const { downloadSchedulePdf } = await import('./staff-schedule-pdf')
      await downloadSchedulePdf(
        date,
        view,
        occurrences,
        admin ? 'Horario del equipo' : `Horario de ${name}`,
      )
    } catch {
      setPdfError('No se pudo generar el PDF. Inténtalo de nuevo.')
    } finally {
      setExporting(false)
    }
  }

  const editAction =
    admin && scopeIds?.length === 1 && people[0] && !loading && !failed ? (
      <Button
        className="mt-3"
        variant="outline"
        onPress={() => setEditingId(people[0]?.userId ?? null)}
      >
        Editar horario
      </Button>
    ) : null

  return (
    <div className={admin ? 'space-y-5' : 'worker-page staff-schedule-page space-y-6'}>
      {embedded || admin ? (
        <header>
          {embedded ? (
            <h2 className="sr-only">{title ?? 'Horarios'}</h2>
          ) : (
            <h1 className="text-xl font-semibold">{title ?? 'Horarios del equipo'}</h1>
          )}
          {editAction}
        </header>
      ) : (
        <WorkspacePageHeading title={title ?? 'Mi horario'} />
      )}
      {colors.isError ? (
        <output className="text-muted-foreground text-sm">
          No se pudieron cargar los colores personalizados; se muestran colores automáticos.
        </output>
      ) : null}
      {loading ? (
        <WorkerLoading label="Cargando horarios…" />
      ) : failed ? (
        <WorkerState
          error
          title="No se pudieron cargar los horarios"
          description="Comprueba tu conexión y vuelve a intentarlo."
          onRetry={() => {
            void schedules.refetch()
            void functions.refetch()
            void absences.refetch()
            if (admin) {
              void team.refetch()
              void workTeams.refetch()
            }
          }}
        />
      ) : (
        <>
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <section
              aria-label={admin ? 'Filtrar trabajadores' : 'Horario'}
              className="max-w-full min-w-0"
            >
              <div className="flex flex-wrap items-center gap-2">
                {admin ? (
                  <>
                    <StaffPeopleFilterPopover
                      people={people}
                      teams={availableTeams}
                      selected={selected}
                      onChange={setSelected}
                      onEdit={setEditingId}
                    />
                    <select
                      aria-label="Filtrar por función"
                      className="border-border bg-background h-9 max-w-full min-w-0 rounded-lg border px-3 text-sm"
                      value={functionFilter}
                      onChange={(event) => setFunctionFilter(event.target.value)}
                    >
                      <option value="">Todas las funciones</option>
                      {(functions.data ?? []).map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </>
                ) : (
                  <p className="min-w-0 flex-1 text-sm">
                    <strong>Mis funciones:</strong>{' '}
                    {(functions.data ?? [])
                      .filter((item) => schedulesByUser.get(userId)?.functionIds.includes(item.id))
                      .map((item) => item.name)
                      .join(', ') || 'Sin funciones asignadas'}
                  </p>
                )}
              </div>
            </section>
            {visible.length > 0 ? (
              <div className="min-w-0 flex-1 basis-full xl:basis-auto">
                <CalendarToolbar
                  value={date}
                  view={view}
                  onDateChange={setDate}
                  onViewChange={setView}
                />
              </div>
            ) : null}
            {visible.length > 0 ? (
              <Button
                variant="outline"
                className="h-9 shrink-0 px-3"
                aria-label={exporting ? 'Generando PDF…' : 'Descargar PDF'}
                isDisabled={exporting || !occurrences.length}
                onPress={() => void download()}
              >
                <span className="sm:hidden">PDF</span>
                <span className="hidden sm:inline">
                  {exporting ? 'Generando PDF…' : 'Descargar PDF'}
                </span>
              </Button>
            ) : null}
          </div>
          {editing ? (
            <StaffScheduleEditor
              key={editing.userId}
              tenantId={tenantId}
              person={editing}
              functions={functions.data ?? []}
              onClose={() => setEditingId(null)}
            />
          ) : null}
          {visible.length > 0 ? (
            <>
              {pdfError ? <p role="alert">{pdfError}</p> : null}
              <EventCalendar
                key={`${view}:${from}`}
                compactEmptyHours
                value={date}
                view={view}
                items={events}
                showInstructions={false}
                showAllDay={false}
                renderDaySummary={(day) => {
                  const count = new Set(
                    occurrences
                      .filter((item) => item.date === dateValue(day))
                      .map((item) => item.userId),
                  ).size
                  return count ? (
                    <span className="text-muted-foreground text-xs">
                      {count} {count === 1 ? 'persona' : 'personas'}
                    </span>
                  ) : null
                }}
                aria-label="Calendario de horarios previstos"
                onItemClick={(item) => {
                  const occurrence = occurrences.find((candidate) => candidate.id === item.id)
                  if (!occurrence) return
                  if (admin) setEditingId(occurrence.userId)
                  else setItemId(occurrence.id)
                }}
                onDayClick={(day) => {
                  setDate(day)
                  setView('day')
                }}
              />
            </>
          ) : null}
          {selectedItem ? (
            <CalendarDetailsDialog
              title={`Horario de ${selectedItem.name}`}
              description="Horario previsto"
              onClose={() => setItemId(null)}
            >
              <p className="text-sm">
                {selectedItem.date} · {calendarTime(selectedItem.start)}–
                {calendarTime(selectedItem.end)}
              </p>
            </CalendarDetailsDialog>
          ) : null}
          {admin && selectedIds.size === 0 ? (
            <p className="text-muted-foreground text-sm">
              Selecciona personas o equipos en el buscador para mostrar el calendario.
            </p>
          ) : visible.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No hay personas de la selección con esta función.
            </p>
          ) : !occurrences.length ? (
            <p className="text-muted-foreground text-sm">
              No hay franjas previstas para este período y selección.
            </p>
          ) : null}
        </>
      )}
    </div>
  )
}
