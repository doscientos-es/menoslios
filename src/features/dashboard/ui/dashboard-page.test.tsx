import type * as ReactQuery from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { DashboardConfig, Estimate, Invoice, LedgerEntry } from '@/shared/domain/types'
import { moveDays, todayInMadrid } from '@/shared/lib/date-range'

import { dashboardWidgets } from '../domain/dashboard-config'
import { DashboardExpenseChart, DashboardIncomeChart } from './dashboard-charts'
import { DashboardPage } from './dashboard-page'

const mocks = vi.hoisted(() => ({
  role: 'admin',
  company: 'office',
  invoices: [] as Invoice[],
  estimates: [] as Estimate[],
  queue: {} as Record<string, unknown>,
  scheduling: {} as Record<string, unknown>,
  billing: {} as Record<string, unknown>,
  queryKeys: [] as unknown[][],
  config: { version: 1, widgets: [] } as DashboardConfig,
  ledger: [] as LedgerEntry[],
}))

vi.mock('@/features/auth', () => ({
  useSession: () => ({ role: mocks.role, tenantId: mocks.company, userId: 'user' }),
  can: (role: string) => role === 'admin',
}))
vi.mock('@/shared/store/store', () => ({
  useTenantData: () => ({
    estimates: mocks.estimates,
    ledger: mocks.ledger,
    clients: [],
    invoices: mocks.invoices,
    tenant: { id: 'office', name: 'Empresa', dashboardConfig: mocks.config },
  }),
  useSaveStatus: () => ({ state: 'saved' }),
  updateTenantData: vi.fn(),
}))
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<typeof ReactQuery>()),
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => {
    mocks.queryKeys.push(queryKey)
    if (queryKey[0] === 'work-orders-pending-scheduling') return mocks.scheduling
    if (queryKey[0] === 'work-billing-queue') return mocks.billing
    return mocks.queue
  },
}))
vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    title,
    search,
    hash,
    className,
  }: {
    children: React.ReactNode
    to: string
    title?: string
    search?: Record<string, string>
    hash?: string
    className?: string
  }) => (
    <a
      href={to + (search ? `?${new URLSearchParams(search)}` : '') + (hash ? `#${hash}` : '')}
      title={title}
      className={className}
    >
      {children}
    </a>
  ),
}))

describe('dashboard customization', () => {
  beforeEach(() => {
    mocks.role = 'admin'
    mocks.company = 'office'
    mocks.invoices = []
    mocks.estimates = []
    mocks.queue = { isPending: true, fetchStatus: 'fetching' }
    mocks.scheduling = { isPending: true, fetchStatus: 'fetching' }
    mocks.billing = { isPending: true, fetchStatus: 'fetching' }
    mocks.queryKeys = []
    mocks.config = { version: 1, widgets: [] }
    mocks.ledger = []
  })

  it('keeps only the summary title in the mobile heading and puts customization with the available modules', () => {
    const html = renderToStaticMarkup(<DashboardPage />)
    expect(html).toContain('<h1>Resumen</h1>')
    expect(html).toMatch(
      /<a href="\/presupuestos" class="[^"]*\bhidden\b[^"]*\bmd:inline-flex\b[^"]*">Ver presupuestos/,
    )
    expect(html.match(/aria-label="Personalizar resumen"/g)).toHaveLength(1)
    const modules = html.slice(html.indexOf('aria-label="Módulos disponibles"'))
    expect(modules).toMatch(/<button[^>]*aria-label="Personalizar resumen"[^>]*>.*?Personalizar/)
  })

  it('still lets an admin customize when all modules are already active', () => {
    mocks.config.widgets = dashboardWidgets.map(({ id }) => id)
    const html = renderToStaticMarkup(<DashboardPage />)
    expect(html).not.toContain('Módulos disponibles')
    const layout = html.slice(html.indexOf('aria-label="Diseño del resumen"'))
    expect(layout).toContain('aria-label="Personalizar resumen"')
    expect(layout).not.toContain('aria-label="Añadir ')
  })

  it('hides customization for people without permission', () => {
    mocks.role = 'user'
    const html = renderToStaticMarkup(<DashboardPage />)
    expect(html).not.toContain('aria-label="Personalizar resumen"')
    expect(html).not.toContain('Personalizar resumen</button>')
    expect(html).not.toContain('Módulos disponibles')
  })

  it('opens the office queues only for an admin of the active company', () => {
    mocks.config.widgets = ['office-inbox']
    const html = renderToStaticMarkup(<DashboardPage />)
    expect(html).toContain('Bandeja de oficina')
    expect(html).toContain('/presupuestos?seguimiento=sin-respuesta')
    expect(html).toContain('/trabajos?tab=anteriores&amp;estado=ready')
    expect(html).toContain('/facturas?tab=trabajos')
    expect(html).toContain(
      `/trabajos?tab=planificacion&amp;period=day&amp;date=${todayInMadrid()}#agenda-por-resolver`,
    )
    expect(html).toContain('/trabajos?tab=revision')
    expect(html).toContain('/facturas?tab=emitidas&amp;cobro=vencidas')
    expect(mocks.queryKeys).toEqual([
      ['product-modules', 'staff', 'office'],
      ['pending-report-reviews', 'office', 0],
      ['work-orders-pending-scheduling', 'office'],
      ['work-billing-queue', 'office', 'user', 0, null, 'prioridad'],
    ])

    mocks.queryKeys = []
    mocks.company = 'other-office'
    expect(renderToStaticMarkup(<DashboardPage />)).not.toContain('Bandeja de oficina')
    mocks.company = 'office'
    mocks.role = 'user'
    expect(renderToStaticMarkup(<DashboardPage />)).not.toContain('Bandeja de oficina')
    expect(mocks.queryKeys).toEqual([])
  })

  it('shows concrete counts for sent estimates, unscheduled work and invoiceable completions', () => {
    mocks.config.widgets = ['office-inbox']
    mocks.estimates = [
      {
        id: 'estimate',
        tenantId: 'office',
        number: 'P-1',
        clientId: 'client',
        title: 'Reparación',
        status: 'sent',
        lines: [],
        discountType: 'none',
        discountValue: 0,
        vatRate: 21,
        milestones: [],
        clauses: '',
        validUntil: '',
        createdAt: '',
      },
    ]
    mocks.scheduling = { fetchStatus: 'idle', data: 2 }
    mocks.billing = {
      fetchStatus: 'idle',
      data: {
        items: [
          { items: [{ action: { kind: 'prepare' } }] },
          { items: [{ action: { kind: 'blocked' } }] },
        ],
        hasNext: false,
        summary: {
          total: 2,
          ready: 1,
          inReview: 0,
          blocked: 1,
          oldestActionableAt: '2026-11-02',
          analysed: 2,
          truncated: false,
        },
      },
    }

    const html = renderToStaticMarkup(<DashboardPage />)
    expect(html).toContain('1 presupuesto pendiente')
    expect(html).toContain('2 trabajos pendientes')
    expect(html).toContain('1 trabajo con acciones · el más antiguo terminó el 2026-11-02')
  })

  it('distinguishes queue loading, error/offline, a known empty queue and partial counts', () => {
    mocks.config.widgets = ['office-inbox']
    const view = () => renderToStaticMarkup(<DashboardPage />)
    expect(view()).toContain('Comprobando la cola…')
    mocks.queue = { isError: true, fetchStatus: 'idle' }
    expect(view()).toContain('No se pudo comprobar. Puedes abrir la cola.')
    expect(view()).not.toContain('No hay partes pendientes.')
    mocks.queue = { fetchStatus: 'paused', data: { items: [], hasMore: false } }
    expect(view()).toContain('Conéctate para comprobar la cola.')
    expect(view()).not.toContain('No hay partes pendientes.')
    mocks.queue = { fetchStatus: 'idle', data: { items: [], hasMore: false } }
    expect(view()).toContain('No hay partes pendientes.')
    mocks.queue = {
      fetchStatus: 'idle',
      data: { items: Array.from({ length: 20 }), hasMore: true },
    }
    expect(view()).toContain('Más de 20 pendientes.')
  })

  it('only shows a known loaded balance, matching the overdue invoice filter', () => {
    mocks.config.widgets = ['office-inbox']
    const view = () => renderToStaticMarkup(<DashboardPage />)
    const invoice: Invoice = {
      id: 'one',
      tenantId: 'office',
      number: 'F-1',
      estimateId: null,
      milestoneId: null,
      workExtraId: null,
      clientId: 'client',
      concept: 'Visita',
      totalCents: 10000,
      paidCents: 2000,
      vatRate: 21,
      status: 'issued',
      documentStatus: 'issued',
      emailAcceptedAt: null,
      issuedAt: '2026-01-01',
      dueDate: moveDays(todayInMadrid(), -1),
    }
    expect(view()).toContain('Abre las emitidas con saldo y vencimiento pasado.')
    mocks.invoices = [
      invoice,
      { ...invoice, id: 'two', dueDate: todayInMadrid() },
      { ...invoice, id: 'three', dueDate: '' },
      { ...invoice, id: 'four', paidCents: 10000 },
    ]
    expect(view()).toMatch(/80,00(?:\s|&nbsp;)€ pendientes/)
  })

  it('lists only missing modules below the active grid', () => {
    mocks.config.widgets = ['income-expenses']
    const html = renderToStaticMarkup(<DashboardPage />)
    expect(html).not.toContain('aria-label="Añadir Ingresos y gastos"')
    expect(html).toContain('aria-label="Añadir Gastos por categoría"')
    expect(html.indexOf('data-dashboard-module="income-expenses"')).toBeLessThan(
      html.indexOf('aria-label="Módulos disponibles"'),
    )
  })

  it('renders each chart’s own format and period controls in its card', () => {
    const html = renderToStaticMarkup(
      <>
        <DashboardIncomeChart
          ledger={[]}
          chart={{ incomeChart: 'lines', incomeMonths: 12 }}
          onChange={vi.fn()}
        />
        <DashboardExpenseChart
          ledger={[]}
          chart={{ format: 'ranking', months: 6 }}
          onChange={vi.fn()}
        />
      </>,
    )
    const settings = html.match(/<fieldset[^>]*>.*?<\/fieldset>/g) ?? []
    expect(settings).toHaveLength(2)
    expect(settings[0]).toContain('Personalizar Ingresos y gastos')
    expect(settings[0]).toContain('Periodo de Ingresos y gastos')
    expect(settings[0]).toContain('Formato de Ingresos y gastos')
    expect(settings[0]).toContain('>12 meses<')
    expect(settings[1]).toContain('Personalizar Gastos por categoría')
    expect(settings[1]).toContain('Periodo de Gastos por categoría')
    expect(settings[1]).toContain('Formato de Gastos por categoría')
    expect(settings[1]).toContain('>6 meses<')
    expect(html).toContain('Últimos 12 meses')
    expect(html).toContain('Últimos 6 meses')
  })

  it('links the metrics to their source sections and explains their meaning', () => {
    mocks.config.widgets = ['key-metrics']
    const html = renderToStaticMarkup(<DashboardPage />)
    expect(html).toMatch(/href="\/presupuestos"[^>]*title="Pendiente de respuesta/)
    expect(html).toMatch(/href="\/contabilidad"[^>]*title="Cobrado este mes/)
    expect(html).toContain('aceptados entre presupuestos aceptados o rechazados')
    expect(html).toContain('0 presupuestos enviados')
    expect(html).toContain('Aceptado y aún sin facturar')
    expect(html).toContain('Gastos')
  })

  it('renders the saved line chart and real expense and movement data', () => {
    const today = new Date()
    const currentMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
    mocks.config = {
      version: 1,
      widgets: ['income-expenses', 'expense-categories', 'recent-movements'],
      widths: { 'income-expenses': 9 },
      incomeChart: 'lines',
      incomeMonths: 12,
    }
    const entry = (
      id: string,
      date: string,
      kind: 'income' | 'expense',
      category: string,
      amountCents: number,
    ): LedgerEntry => ({
      id,
      date,
      kind,
      category,
      amountCents,
      tenantId: 'test',
      concept: id,
      vatRate: 0,
      estimateId: null,
      milestoneId: null,
    })
    mocks.ledger = [
      entry('Cobro', `${currentMonth}-01`, 'income', 'Servicios', 20000),
      entry('Compra', `${currentMonth}-02`, 'expense', 'Material', 3000),
      entry('Anterior', '2000-01-01', 'expense', 'Antiguo', 9000),
    ]
    const html = renderToStaticMarkup(<DashboardPage />)
    expect(html).toMatch(/data-dashboard-module="income-expenses"[^>]*--dashboard-span:9/)
    expect(html).toContain('Últimos 12 meses')
    expect(html).toContain('aria-label="Líneas de ingresos y gastos por mes"')
    expect(html).toContain('Ver datos por mes')
    expect(html).toContain('Material')
    expect(html).not.toContain('Antiguo')
    expect(html).toContain('Compra')
    expect(html).toContain('Cobro')
    expect(html.indexOf('Compra')).toBeLessThan(html.indexOf('Cobro'))
    expect(html).toContain('Ver apuntes')
  })
})
