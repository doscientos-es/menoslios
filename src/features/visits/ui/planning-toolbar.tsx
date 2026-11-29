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
  count: number | undefined
  onChange: (update: WorkPlanningSearch, replace?: boolean) => void
  onCreate: () => void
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
  const active = selects.filter(({ key }) => filters[key])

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
              <Button size="sm" className="max-md:min-h-11" onPress={onCreate}>
                <PlusIcon aria-hidden="true" />
                Nueva visita
              </Button>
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
            aria-label="Buscar cliente o centro"
            placeholder="Buscar cliente o centro…"
            className="h-9 pl-8 max-md:h-11"
            value={filters.q ?? ''}
            onChange={(event) => onChange({ q: event.target.value || undefined }, true)}
          />
        </div>
        <FilterDisclosure context="planificación" activeCount={active.length}>
          {selects.map(({ key, label, options }) => (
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
            {count} {count === 1 ? 'trabajo' : 'trabajos'}
          </output>
        ) : null}
      </div>
    </section>
  )
}
