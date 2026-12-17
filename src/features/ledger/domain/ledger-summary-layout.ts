import {
  categoryChartFormats,
  type CategoryChartFormat,
} from '@/shared/domain/category-chart-format'
import { snapDashboardWidth } from '@/shared/domain/dashboard-layout'
import { monthlyChartFormats, type MonthlyChartFormat } from '@/shared/domain/monthly-chart-format'

export const accountingDatasetLabels = {
  clients: 'Exportar clientes',
  invoices: 'Exportar facturas',
  payments: 'Exportar cobros',
  expenses: 'Exportar gastos',
} as const

export type AccountingDataset = keyof typeof accountingDatasetLabels
export type LedgerExport = 'book' | 'vat' | AccountingDataset
export type LedgerChart = MonthlyChartFormat | 'table' | CategoryChartFormat

type ModuleDefinition = {
  title: string
  width: number
  description?: string
  charts?: readonly LedgerChart[]
  export?: LedgerExport
  adminOnly?: boolean
}

const modules = {
  income: { title: 'Ingresos sin IVA', width: 3 },
  expenses: { title: 'Gastos sin IVA', width: 3 },
  result: { title: 'Resultado sin IVA', width: 3 },
  vat: { title: 'Saldo de IVA estimado', width: 3 },
  monthly: {
    title: 'Ingresos y gastos por mes',
    width: 6,
    charts: [...monthlyChartFormats, 'table'],
  },
  categories: { title: 'Gastos por categoría', width: 6, charts: categoryChartFormats },
  recent: { title: 'Últimos apuntes', width: 6 },
  'import-entries': {
    title: 'Importar apuntes',
    width: 6,
    description: 'Añade ingresos y gastos desde Excel.',
  },
  'csv-book': {
    title: 'CSV para la gestoría',
    width: 6,
    export: 'book',
    description: 'Libro de ingresos y gastos del periodo seleccionado.',
  },
  'csv-vat': {
    title: 'Exportar IVA trimestral',
    width: 6,
    export: 'vat',
    description: 'IVA por trimestre según los filtros y el periodo fiscal.',
  },
  'csv-clients': {
    title: accountingDatasetLabels.clients,
    width: 6,
    export: 'clients',
    description: 'Todos los clientes autorizados, sin filtro de periodo.',
    adminOnly: true,
  },
  'csv-invoices': {
    title: accountingDatasetLabels.invoices,
    width: 6,
    export: 'invoices',
    description: 'Todas las facturas autorizadas, sin filtro de periodo.',
    adminOnly: true,
  },
  'csv-payments': {
    title: accountingDatasetLabels.payments,
    width: 6,
    export: 'payments',
    description: 'Todos los cobros y devoluciones autorizados, sin filtro de periodo.',
    adminOnly: true,
  },
  'csv-expenses': {
    title: accountingDatasetLabels.expenses,
    width: 6,
    export: 'expenses',
    description: 'Todos los gastos autorizados, sin filtro de periodo.',
    adminOnly: true,
  },
} as const satisfies Record<string, ModuleDefinition>

export type LedgerModuleId = keyof typeof modules
export type LedgerModule = {
  id: LedgerModuleId
  width: number
  chart?: LedgerChart
  months?: 'all' | 6 | 12
}
export type LedgerSummaryLayout = { version: 1; modules: LedgerModule[] }

const defaultModules: LedgerModuleId[] = [
  'result',
  'income',
  'expenses',
  'vat',
  'monthly',
  'categories',
  'recent',
]
const moduleIds = Object.keys(modules) as LedgerModuleId[]

export function ledgerModuleDefinition(id: LedgerModuleId): ModuleDefinition {
  return modules[id]
}

export function availableLedgerModules(canExportDatasets: boolean): LedgerModuleId[] {
  return moduleIds.filter((id) => canExportDatasets || !ledgerModuleDefinition(id).adminOnly)
}

function moduleFrom(id: LedgerModuleId, saved: Record<string, unknown>): LedgerModule {
  const definition = ledgerModuleDefinition(id)
  const chart =
    definition.charts?.find((option) => option === saved.chart) ?? definition.charts?.[0]
  return {
    id,
    width: snapDashboardWidth(saved.width, definition.width),
    ...(chart ? { chart } : {}),
    ...(id === 'monthly' ? { months: saved.months === 12 ? 12 : 6 } : {}),
    ...(id === 'categories'
      ? { months: saved.months === 6 || saved.months === 12 ? saved.months : 'all' }
      : {}),
  }
}

export function newLedgerModule(id: LedgerModuleId): LedgerModule {
  return moduleFrom(id, {})
}

export function defaultLedgerSummary(): LedgerSummaryLayout {
  return {
    version: 1,
    modules: defaultModules.map((id) =>
      id === 'recent' ? { id, width: 12 } : newLedgerModule(id),
    ),
  }
}

export function resolveLedgerSummary(
  value: unknown,
  canExportDatasets: boolean,
): LedgerSummaryLayout {
  if (
    !value ||
    typeof value !== 'object' ||
    !('version' in value) ||
    value.version !== 1 ||
    !('modules' in value) ||
    !Array.isArray(value.modules)
  )
    return defaultLedgerSummary()

  const allowed = availableLedgerModules(canExportDatasets)
  const seen = new Set<LedgerModuleId>()
  const reconciled: LedgerModule[] = []
  for (const entry of value.modules) {
    if (!entry || typeof entry !== 'object') continue
    const saved = entry as Record<string, unknown>
    const id = allowed.find((option) => option === saved.id)
    if (!id || seen.has(id)) continue
    seen.add(id)
    reconciled.push(moduleFrom(id, saved))
  }
  return { version: 1, modules: reconciled }
}
