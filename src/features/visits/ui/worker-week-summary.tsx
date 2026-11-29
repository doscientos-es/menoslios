import { Button } from '@doscientos/ui'

import { calendarDate } from '@/shared/lib/date-range'

import type { workerWeekSummary } from '../domain/worker-week-summary'

const shortDate = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric' })
const fullDate = new Intl.DateTimeFormat('es-ES', { dateStyle: 'full' })
const visitCount = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`

export function WorkerWeekSummary({
  summary,
  today,
  onSelectDay,
}: {
  summary: ReturnType<typeof workerWeekSummary>
  today: string
  onSelectDay: (date: string) => void
}) {
  return (
    <section
      aria-label="Resumen de la semana"
      className="border-border bg-card space-y-3 rounded-xl border p-3 sm:p-4"
    >
      <h2 className="font-semibold">Resumen de la semana</h2>
      <p className="text-muted-foreground text-sm">
        {visitCount(summary.completed, 'visita hecha', 'visitas hechas')}
        {' · '}
        {visitCount(summary.planned, 'visita prevista', 'visitas previstas')}
      </p>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {summary.days.map(({ date, completed, planned }) => {
          const value = calendarDate(date)
          const counts =
            completed + planned
              ? `${visitCount(completed, 'hecha', 'hechas')} · ${visitCount(planned, 'prevista', 'previstas')}`
              : 'Sin visitas'
          return (
            <li key={date} className="min-w-0">
              <Button
                variant={today === date ? 'secondary' : 'outline'}
                className="h-auto min-h-11 w-full flex-col items-start gap-0.5 px-2 py-1.5 text-left whitespace-normal"
                aria-label={`Abrir jornada del ${fullDate.format(value)}: ${counts}`}
                aria-current={today === date ? 'date' : false}
                onPress={() => onSelectDay(date)}
              >
                <time dateTime={date} className="font-medium first-letter:uppercase">
                  {shortDate.format(value)}
                </time>
                <span className="text-muted-foreground text-xs">{counts}</span>
              </Button>
            </li>
          )
        })}
      </ul>
      <p className="text-muted-foreground text-xs">Las previstas incluyen las visitas en curso.</p>
    </section>
  )
}
