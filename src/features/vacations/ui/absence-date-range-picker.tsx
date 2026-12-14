import { DateRangeCalendar, DateRangePicker } from '@doscientos/ui'

const presetKeys = ['today', 'yesterday', 'thisWeek', 'nextWeek', 'thisMonth'] as const
const labels = {
  empty: 'Elige un día o un rango',
  noEnd: 'Sin fecha de fin',
} as const

export function AbsenceDateRangePicker({
  start,
  end,
  endOptional,
  mode = 'absence',
  onChange,
}: {
  start: string
  end: string
  endOptional: boolean
  mode?: 'absence' | 'filter'
  onChange: (start: string, end: string) => void
}) {
  const props = {
    start,
    end,
    onChange,
    locale: 'es-ES',
    presetKeys,
    labels,
    label: mode === 'filter' ? 'Filtrar por fechas' : 'Fechas de la ausencia',
    allowOpenStart: mode === 'filter',
    allowOpenEnd: mode === 'filter' || endOptional,
  }

  return mode === 'filter' ? (
    <DateRangeCalendar {...props} />
  ) : (
    <div className="min-w-0 sm:col-span-2">
      <DateRangePicker {...props} clearable />
    </div>
  )
}
