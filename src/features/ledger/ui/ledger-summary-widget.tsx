import { Button } from '@doscientos/ui'
import { DownloadSimple, UploadSimple } from '@phosphor-icons/react'

import {
  resolveCategoryChartFormat,
  type CategoryChartFormat,
} from '@/shared/domain/category-chart-format'
import { formatEuros } from '@/shared/domain/money'
import { resolveMonthlyChartFormat } from '@/shared/domain/monthly-chart-format'
import { categoryTotals, filterByRecentMonths } from '@/shared/domain/stats'
import { ChartCard, EmptyHint } from '@/shared/ui/chart-card'
import {
  chartFormats,
  ChartOptionField,
  ChartPeriodField,
  chartPeriodLabels,
} from '@/shared/ui/chart-settings'
import { ExpenseCategoryPlot } from '@/shared/ui/expense-category-plot'
import { fieldIcons } from '@/shared/ui/field-icons'
import { MonthlyChart, MonthlyTable } from '@/shared/ui/monthly-chart'
import { StatCard } from '@/shared/ui/stat-card'

import type { ledgerSummaryData } from '../domain/ledger-summary-data'
import {
  ledgerModuleDefinition,
  type LedgerExport,
  type LedgerModule,
} from '../domain/ledger-summary-layout'
import type { LedgerExportAction } from './use-ledger-exports'

export function LedgerSummaryWidget({
  module,
  data,
  exportAction,
  onImport,
  onInspect,
  onChange,
}: {
  module: LedgerModule
  data: ReturnType<typeof ledgerSummaryData>
  exportAction: (id: LedgerExport) => LedgerExportAction
  onImport: () => void
  onInspect: (target: 'income' | 'expense' | 'apuntes' | 'iva') => void
  onChange?: ((patch: Partial<Omit<LedgerModule, 'id'>>) => void) | undefined
}) {
  const definition = ledgerModuleDefinition(module.id)
  const { title, description } = definition
  const importing = module.id === 'import-entries'
  if (importing || definition.export) {
    const action = definition.export
      ? exportAction(definition.export)
      : { run: onImport, disabled: false }
    return (
      <ChartCard title={title} {...(description ? { description } : {})}>
        <Button
          variant="outline"
          size="sm"
          aria-label={importing ? 'Importar de Excel' : `Descargar ${title}`}
          isDisabled={action.disabled}
          onPress={action.run}
        >
          {importing ? (
            <>
              <UploadSimple aria-hidden="true" className="size-4" /> Importar de Excel
            </>
          ) : (
            <>
              <DownloadSimple aria-hidden="true" className="size-4" /> Descargar CSV
            </>
          )}
        </Button>
      </ChartCard>
    )
  }

  const trend = data.series.slice(-6)
  const { result, margin } = data
  const vatBalance = data.vat.collected - data.vat.paid
  const inspect = (target: Parameters<typeof onInspect>[0], card: React.ReactNode) =>
    onChange ? (
      card
    ) : (
      <button
        type="button"
        className="group focus-visible:ring-ring hover:ring-primary/40 h-full w-full cursor-pointer rounded-lg text-left hover:ring-1 focus-visible:ring-2"
        onClick={() => onInspect(target)}
      >
        {card}
        <span className="sr-only">{target === 'iva' ? 'Ver IVA trimestral' : 'Ver apuntes'}</span>
      </button>
    )
  switch (module.id) {
    case 'income':
      return inspect(
        'income',
        <StatCard
          variant="dashboard"
          label={title}
          value={formatEuros(data.salesBase)}
          hint={`Con IVA: ${formatEuros(data.income)}`}
          tone="success"
          icon={fieldIcons.euro}
          trend={trend.map((m) => m.income)}
        />,
      )
    case 'expenses':
      return inspect(
        'expense',
        <StatCard
          variant="dashboard"
          label={title}
          value={formatEuros(data.purchasesBase)}
          hint={`Con IVA: ${formatEuros(data.expenses)}`}
          tone="danger"
          icon={fieldIcons.tag}
          trend={trend.map((m) => m.expense)}
        />,
      )
    case 'result':
      return inspect(
        'apuntes',
        <StatCard
          variant="dashboard"
          className="border-primary/30 bg-primary/5"
          label={title}
          value={formatEuros(result)}
          hint={
            margin === null
              ? 'Margen no disponible'
              : `Margen ${margin.toLocaleString('es-ES', { style: 'percent', maximumFractionDigits: 1 })}`
          }
          tone={result < 0 ? 'danger' : 'default'}
          icon={fieldIcons.bank}
          trend={trend.map((m) => m.income - m.expense)}
        />,
      )
    case 'vat':
      return inspect(
        'iva',
        <StatCard
          variant="dashboard"
          label={title}
          value={formatEuros(vatBalance)}
          hint={
            data.reviewCount
              ? `En revisión: ${data.reviewCount} · Ver IVA`
              : vatBalance < 0
                ? 'A compensar · Ver IVA'
                : vatBalance > 0
                  ? 'A ingresar · Ver IVA'
                  : 'Sin saldo · Ver IVA'
          }
          tone={data.reviewCount ? 'warning' : 'info'}
          icon={fieldIcons.percent}
        />,
      )
    case 'monthly': {
      const range = module.months === 12 ? 12 : 6
      const months = data.bounded ? data.series : data.series.slice(-range)
      return (
        <ChartCard
          title={title}
          description={
            data.quarter
              ? 'Los tres meses del trimestre seleccionado · Sin IVA'
              : data.bounded
                ? `${months[0]?.key} – ${months.at(-1)?.key} · Sin IVA`
                : `Últimos ${months.length} meses · Sin IVA`
          }
          settings={
            onChange ? (
              <LedgerChartControls
                module={module}
                onChange={onChange}
                period={
                  data.bounded ? null : (
                    <ChartPeriodField
                      title={title}
                      option={{
                        value: range,
                        choices: [6, 12],
                        onChange: (months) => onChange({ months }),
                      }}
                    />
                  )
                }
              />
            ) : null
          }
        >
          {module.chart === 'table' ? (
            <MonthlyTable months={months} showResult />
          ) : (
            <MonthlyChart
              data={months}
              format={resolveMonthlyChartFormat(module.chart)}
              showResult
            />
          )}
        </ChartCard>
      )
    }
    case 'categories': {
      const range = module.months ?? 'all'
      return (
        <ChartCard
          title={title}
          description={`${data.bounded ? 'Periodo seleccionado' : chartPeriodLabels[range]} · Sin IVA`}
          settings={
            onChange ? (
              <LedgerChartControls
                module={module}
                onChange={onChange}
                period={
                  data.bounded ? null : (
                    <ChartPeriodField
                      title={title}
                      option={{
                        value: range,
                        choices: ['all', 6, 12],
                        onChange: (months) => onChange({ months }),
                      }}
                    />
                  )
                }
              />
            ) : null
          }
        >
          <LedgerExpensePlot
            data={data}
            range={range}
            format={resolveCategoryChartFormat(module.chart)}
          />
        </ChartCard>
      )
    }
    case 'recent':
      return (
        <ChartCard title={title} description="Últimos cinco movimientos · Importes con IVA">
          {data.entries.length ? (
            <ul className="divide-border divide-y">
              {data.entries.slice(0, 5).map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 flex-[1_1_10rem] wrap-anywhere">
                    <span className="font-medium">{entry.concept}</span>
                    <p className="text-muted-foreground text-xs">
                      {entry.date} · {entry.counterpartyName || entry.category} ·{' '}
                      {entry.kind === 'expense'
                        ? entry.amountCents < 0
                          ? 'Abono'
                          : 'Gasto'
                        : entry.amountCents < 0
                          ? 'Reembolso'
                          : 'Ingreso'}
                    </p>
                  </div>
                  <span className="ml-auto font-semibold wrap-anywhere tabular-nums">
                    {formatEuros(entry.kind === 'income' ? entry.amountCents : -entry.amountCents)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyHint title="No hay apuntes en este periodo" />
          )}
          <Button variant="ghost" size="sm" onPress={() => onInspect('apuntes')}>
            Ver libro de apuntes
          </Button>
        </ChartCard>
      )
    default:
      return null
  }
}

function LedgerChartControls({
  module,
  period,
  onChange,
}: {
  module: LedgerModule
  period: React.ReactNode
  onChange: (patch: Partial<Omit<LedgerModule, 'id'>>) => void
}) {
  const { charts, title } = ledgerModuleDefinition(module.id)
  return (
    <>
      {charts && module.chart ? (
        <ChartOptionField
          label={`Formato de ${title}`}
          names={chartFormats}
          option={{
            value: module.chart,
            choices: charts,
            onChange: (chart) => onChange({ chart }),
          }}
        />
      ) : null}
      {period}
    </>
  )
}

function LedgerExpensePlot({
  data,
  range,
  format,
}: {
  data: ReturnType<typeof ledgerSummaryData>
  range: 'all' | 6 | 12
  format: CategoryChartFormat
}) {
  const entries = data.bounded
    ? data.bases
    : filterByRecentMonths(data.bases, range, (entry) => entry.date)
  const items = categoryTotals(entries, 'expense')
  return (
    <ExpenseCategoryPlot
      items={items}
      format={items.some((item) => item.value < 0) ? 'ranking' : format}
    />
  )
}
