import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@doscientos/ui'

import { formatEuros } from '@/shared/domain/money'
import type { MonthlyChartFormat } from '@/shared/domain/monthly-chart-format'
import type { MonthPoint } from '@/shared/domain/stats'

import { EmptyHint } from './chart-card'
import { monthlyChartOption, monthlyMetrics, monthlyValue } from './chart-options'
import { ChartPlot } from './chart-plot'
import { chartFormats } from './chart-settings'
import { fieldIcons } from './field-icons'

function monthlyLabel(showResult: boolean) {
  return showResult ? 'Ingresos, gastos y resultado por mes' : 'Ingresos y gastos por mes'
}

export function MonthlyChart({
  data,
  format,
  showResult = false,
}: {
  data: MonthPoint[]
  format: MonthlyChartFormat
  showResult?: boolean
}) {
  if (data.every(({ income, expense }) => income === 0 && expense === 0)) {
    return (
      <EmptyHint
        icon={fieldIcons.bank}
        title="Sin movimientos todavía"
        description="Cuando registres cobros y gastos verás aquí su evolución mes a mes."
      />
    )
  }

  return (
    <figure
      aria-label={`${chartFormats[format]} de ${monthlyLabel(showResult).toLowerCase()}`}
      className="space-y-2"
    >
      <div
        className="text-muted-foreground flex flex-wrap justify-end gap-4 text-xs"
        aria-hidden="true"
      >
        {monthlyMetrics(showResult).map(({ key, label, color }) => (
          <span key={key} className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ backgroundColor: color }} /> {label}
          </span>
        ))}
      </div>
      <ChartPlot option={monthlyChartOption(data, format, showResult)} className="h-52 w-full" />
      <details>
        <summary className="text-muted-foreground inline-flex w-fit cursor-pointer items-center text-xs max-md:min-h-11 max-md:text-sm">
          Ver datos por mes
        </summary>
        <div className="mt-2">
          <MonthlyTable months={data} showResult={showResult} />
        </div>
      </details>
    </figure>
  )
}

export function MonthlyTable({
  months,
  showResult = false,
}: {
  months: MonthPoint[]
  showResult?: boolean
}) {
  const metrics = monthlyMetrics(showResult)
  return (
    <Table aria-label={monthlyLabel(showResult)}>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">Mes</TableHead>
          {metrics.map(({ key, label }) => (
            <TableHead key={key} scope="col" className="text-right">
              {label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {months.map((month) => (
          <TableRow key={month.key}>
            <TableHead scope="row">
              {month.label} {month.key.slice(0, 4)}
            </TableHead>
            {metrics.map(({ key }) => (
              <TableCell key={key} className="text-right tabular-nums">
                {formatEuros(monthlyValue(month, key))}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
