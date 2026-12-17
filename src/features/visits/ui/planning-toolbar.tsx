import {
  Button,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
} from '@doscientos/ui'
import { CaretDownIcon, MagnifyingGlassIcon, PlusIcon, XIcon } from '@phosphor-icons/react'

import type { WorkPlanningSearch } from '@/shared/domain/work-planning-search'
import { calendarDate, dateValue } from '@/shared/lib/date-range'
import { CalendarToolbar } from '@/shared/ui/calendar-toolbar'
import { FilterDisclosure } from '@/shared/ui/filter-disclosure'
import { SelectField } from '@/shared/ui/form'

import type { TechnicianOption, VisitStatus } from '../application/visit-actions'
import type { AgendaPeriod, AgendaView } from './agenda-search'

const kinds = { all: 'Todo', work: 'Actividad', payments: 'Pagos' } as const
const views = { calendar: 'Calendario', list: 'Lista' } as const

export function PlanningToolbar({
  date,
  today,
  period,
  view,
  filters,
  technicians,
  teams,
  statusLabels,
  global = false,
  count,
  onChange,
  onCreate,
}: {
  date: string
  today: string
  period: AgendaPeriod
  view: AgendaView
  filters: WorkPlanningSearch
  technicians: TechnicianOption[]
  teams: { id: string; name: string }[]
  statusLabels: Record<VisitStatus, string>
  global?: boolean
  count: number | undefined
  onChange: (update: WorkPlanningSearch, replace?: boolean) => void
  onCreate?: (() => void) | undefined
}) {
  const selects = [
    {
      key: 'technician',
      label: 'Técnico',
      options: [
        { value: '', label: 'Todos los técnicos' },
        { value: 'unassigned', label: 'Sin persona ni equipo' },
        ...technicians.map(({ id, label }) => ({ value: id, label })),
      ],
    },
    {
      key: 'team',
      label: 'Equipo',
      options: [
        { value: '', label: 'Todos los equipos' },
        { value: 'unassigned', label: 'Sin equipo' },
        ...teams.map(({ id, name }) => ({ value: id, label: name })),
      ],
    },
    {
      key: 'status',
      label: 'Estado',
      options: [
        { value: '', label: 'Todos los estados' },
        ...Object.entries(statusLabels).map(([value, label]) => ({ value, label })),
      ],
    },
  ] as const
  const workFilters = !global || filters.kind !== 'payments' ? selects : []
  const active = workFilters.filter(({ key }) => filters[key])
  const currentKind = filters.kind ?? 'all'

  return (
    <section
      aria-label="Controles de planificación"
      className="border-border bg-card min-w-0 divide-y rounded-lg border"
    >
      <div className="px-2 py-1.5 md:px-3 md:py-2">
        <CalendarToolbar
          value={calendarDate(date)}
          view={period}
          today={calendarDate(today)}
          onDateChange={(value) => onChange({ date: dateValue(value) })}
          onViewChange={(period) => onChange({ period })}
          actions={
            <>
              <DropdownMenuTrigger>
                <Button
                  size="sm"
                  variant="ghost"
                  className="max-md:min-h-11"
                  aria-label={`Vista: ${views[view]}`}
                >
                  {views[view]}
                  <CaretDownIcon aria-hidden="true" className="size-3.5" />
                </Button>
                <DropdownMenuContent
                  placement="bottom end"
                  selectionMode="single"
                  disallowEmptySelection
                  selectedKeys={[view]}
                >
                  {(Object.keys(views) as AgendaView[]).map((id) => (
                    <DropdownMenuItem
                      id={id}
                      key={id}
                      textValue={views[id]}
                      onAction={() => onChange({ view: id })}
                    >
                      {views[id]}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenuTrigger>
              {onCreate ? (
                <Button size="sm" className="max-md:min-h-11" onPress={onCreate}>
                  <PlusIcon aria-hidden="true" />
                  Nueva visita
                </Button>
              ) : null}
            </>
          }
        />
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2 px-2 py-1.5 md:px-3 md:py-2">
        <div className="relative min-w-36 flex-1 sm:max-w-72">
          <MagnifyingGlassIcon
            aria-hidden="true"
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
          />
          <Input
            type="search"
            aria-label={global ? 'Buscar en el calendario' : 'Buscar cliente o centro'}
            placeholder={global ? 'Buscar en el calendario…' : 'Buscar cliente o centro…'}
            className="h-9 pl-8 max-md:h-11"
            value={filters.q ?? ''}
            onChange={(event) => onChange({ q: event.target.value || undefined }, true)}
          />
        </div>
        {global ? (
          <DropdownMenuTrigger>
            <Button
              size="sm"
              variant="outline"
              className="max-md:min-h-11"
              aria-label={`Mostrar: ${kinds[currentKind]}`}
            >
              {kinds[currentKind]}
              <CaretDownIcon aria-hidden="true" className="size-3.5" />
            </Button>
            <DropdownMenuContent
              selectionMode="single"
              disallowEmptySelection
              selectedKeys={[currentKind]}
            >
              {(Object.keys(kinds) as (keyof typeof kinds)[]).map((id) => (
                <DropdownMenuItem
                  id={id}
                  key={id}
                  textValue={kinds[id]}
                  onAction={() => onChange({ kind: id === 'all' ? undefined : id })}
                >
                  {kinds[id]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenuTrigger>
        ) : null}
        {workFilters.length ? (
          <FilterDisclosure
            context={global ? 'actividad' : 'planificación'}
            activeCount={active.length}
          >
            {workFilters.map(({ key, label, options }) => (
              <SelectField
                key={key}
                label={label}
                className="w-full"
                value={filters[key] ?? ''}
                options={[...options]}
                onChange={(value) => onChange({ [key]: value || undefined })}
              />
            ))}
          </FilterDisclosure>
        ) : null}
        {active.map(({ key, label, options }) => {
          const selected = options.find((option) => option.value === filters[key])?.label ?? label
          return (
            <Button
              key={key}
              size="sm"
              variant="outline"
              className="max-w-full max-md:min-h-11"
              aria-label={`Quitar filtro ${label}: ${selected}`}
              onPress={() => onChange({ [key]: undefined })}
            >
              <span className="truncate">{selected}</span>
              <XIcon aria-hidden="true" />
            </Button>
          )
        })}
        {active.length > 0 || filters.q ? (
          <Button
            size="sm"
            variant="ghost"
            className="max-md:min-h-11"
            onPress={() =>
              onChange({ technician: undefined, team: undefined, status: undefined, q: undefined })
            }
          >
            Limpiar filtros
          </Button>
        ) : null}
        {count !== undefined ? (
          <output aria-live="polite" className="text-muted-foreground ml-auto text-sm tabular-nums">
            {count}{' '}
            {global ? (count === 1 ? 'evento' : 'eventos') : count === 1 ? 'trabajo' : 'trabajos'}
          </output>
        ) : null}
      </div>
    </section>
  )
}
