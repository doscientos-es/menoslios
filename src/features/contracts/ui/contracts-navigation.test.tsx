import type { ComponentProps, ReactNode } from 'react'
import type * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { todayInMadrid } from '@/shared/lib/date-range'

import { ContractsPage } from './contracts-page'

const state = vi.hoisted(() => ({
  tab: undefined as 'trabajos' | 'plantillas' | undefined,
  navigate: vi.fn(),
  selectTab: undefined as ((key: string) => void) | undefined,
  queries: [] as unknown[][],
  states: [] as unknown[],
  cursor: 0,
  filters: new Map<string, (value: string) => void>(),
  actions: new Map<string, () => void>(),
  rows: [] as Array<() => void>,
  statuses: [] as string[],
  collections: [] as ({
    due_on: string
    source: 'invoice' | 'draft'
    is_overdue: boolean
  } | null)[],
  loadContracts: vi.fn(),
  queryFn: undefined as (() => Promise<unknown>) | undefined,
  canWriteContracts: false,
}))

vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof React>()),
  useState: (initial: unknown) => {
    const index = state.cursor++
    if (!(index in state.states))
      state.states[index] = typeof initial === 'function' ? initial() : initial
    return [
      state.states[index],
      (value: unknown) => {
        state.states[index] = value
      },
    ]
  },
}))
vi.mock('@doscientos/ui', () => {
  const Container = ({ children }: { children: ReactNode }) => <div>{children}</div>
  return {
    Button: ({ children, onPress }: { children: string; onPress: () => void }) => {
      state.actions.set(children, onPress)
      return <button>{children}</button>
    },
    Badge: Container,
    Checkbox: Container,
    Popover: ({ trigger }: { trigger: ReactNode }) => <>{trigger}</>,
    IconButton: ({ label }: { label: string }) => <button aria-label={label} />,
    Card: Container,
    CardContent: Container,
    Table: ({
      containerClassName,
      ...props
    }: ComponentProps<'table'> & { containerClassName?: string }) => (
      <div className={containerClassName}>
        <table {...props} />
      </div>
    ),
    TableHeader: ({ children }: { children: ReactNode }) => <thead>{children}</thead>,
    TableBody: ({ children }: { children: ReactNode }) => <tbody>{children}</tbody>,
    TableFooter: ({ children }: { children: ReactNode }) => <tfoot>{children}</tfoot>,
    TableRow: ({ children }: { children: ReactNode }) => <tr>{children}</tr>,
    TableHead: ({ children }: { children: ReactNode }) => <th>{children}</th>,
    TableCell: ({ children }: { children: ReactNode }) => <td>{children}</td>,
    Tabs: ({
      children,
      onSelectionChange,
    }: {
      children: ReactNode
      onSelectionChange: (key: string) => void
    }) => {
      state.selectTab = onSelectionChange
      return <div>{children}</div>
    },
    TabsContent: Container,
    TabsList: Container,
    TabsTrigger: Container,
  }
})
vi.mock('@tanstack/react-router', () => ({
  useSearch: () => ({ tab: state.tab }),
  useNavigate: () => state.navigate,
  Link: ({
    children,
    to,
    params,
    hash,
  }: {
    children: ReactNode
    to: string
    params?: { contractId: string }
    hash?: string
  }) => (
    <a href={`${to.replace('$contractId', params?.contractId ?? '')}${hash ? `#${hash}` : ''}`}>
      {children}
    </a>
  ),
}))
vi.mock('@tanstack/react-query', () => ({
  queryOptions: (options: unknown) => options,
  useQuery: ({ queryKey, queryFn }: { queryKey: unknown[]; queryFn: () => Promise<unknown> }) => {
    if (queryKey[0] === 'service-contracts' && queryKey[2] === 'filtered-total') {
      // The totals query is not part of the navigation/pagination assertions.
      return { isSuccess: true, data: state.statuses.length * 10000 }
    }
    state.queries.push(queryKey)
    if (queryKey[0] === 'service-contracts') {
      state.queryFn = queryFn
      return {
        isSuccess: true,
        data: {
          items: state.statuses.map((status, index) => ({
            id: `contract-${index}`,
            title: `Contrato ${index}`,
            client_id: 'client-1',
            status,
            price_cents: 10000,
            billing_frequency: 'monthly',
            next_collection: state.collections[index] ?? null,
          })),
          count: state.statuses.length ? 40 : 0,
          pageSize: 20,
        },
      }
    }
    return {
      data: {
        items: [
          {
            id: 'job-1',
            title: 'Limpieza',
            configured: false,
            contract: {
              id: 'contract-1',
              client_id: 'client-1',
              title: 'Contrato A',
              status: 'active',
            },
          },
        ],
        count: 1,
        pageSize: 20,
      },
    }
  },
}))
vi.mock('@/features/auth', () => ({
  can: () => state.canWriteContracts,
  useSession: () => ({ role: 'admin' }),
}))
vi.mock('./contract-template-library', () => ({
  ContractTemplateLibrary: () => <span>Editor de plantilla</span>,
}))
vi.mock('@/shared/store/store', () => ({
  useTenantData: () => ({ tenant: { id: 'tenant' }, clients: [{ id: 'client-1', name: 'Ana' }] }),
}))
vi.mock('@/shared/ui/page-states', () => ({
  EmptyPanel: ({ title }: { title: string }) => <h2>{title}</h2>,
}))
vi.mock('@/shared/ui/navigable-table-row', () => ({
  NavigableTableRow: ({ children, onOpen }: { children: ReactNode; onOpen: () => void }) => {
    state.rows.push(onOpen)
    return <tr>{children}</tr>
  },
}))
vi.mock('@/shared/ui/form', () => ({
  SelectField: ({
    label,
    value,
    onChange,
  }: {
    label: string
    value: string
    onChange: (value: string) => void
  }) => {
    state.filters.set(label, onChange)
    return <span aria-label={label}>{value}</span>
  },
}))
vi.mock('../application/contract-actions', () => ({ listServiceContracts: state.loadContracts }))
vi.mock('../application/cleaning-service-actions', () => ({ listContractJobs: vi.fn() }))
vi.mock('./contract-actions', () => ({
  ContractActions: ({ contract }: { contract: { title: string } }) => (
    <button aria-label={`Acciones de ${contract.title}`}>Acciones</button>
  ),
}))

describe('contracts navigation', () => {
  beforeEach(() => {
    state.tab = undefined
    state.queries = []
    state.selectTab = undefined
    state.navigate.mockClear()
    state.states = []
    state.cursor = 0
    state.filters.clear()
    state.actions.clear()
    state.rows = []
    state.statuses = []
    state.collections = []
    state.loadContracts.mockClear()
    state.canWriteContracts = false
  })

  it('opens the contract list first and switches to contracted jobs', () => {
    const html = renderToStaticMarkup(<ContractsPage />)
    expect(html).toMatch(/<h1[^>]*>Contratos<\/h1>/)
    expect(html).toContain('Aún no hay contratos')
    expect(html).toContain('href="/trabajos"')
    expect(state.queries.map((key) => key[0])).toEqual(['service-contracts'])
    state.selectTab?.('trabajos')
    expect(state.navigate).toHaveBeenCalledWith({ to: '/contratos', search: { tab: 'trabajos' } })
  })

  it('only shows template customization to users allowed to edit contracts', () => {
    state.tab = 'plantillas'
    const restricted = renderToStaticMarkup(<ContractsPage />)
    expect(restricted).not.toContain('Plantillas')
    expect(restricted).not.toContain('Editor de plantilla')
    state.canWriteContracts = true
    state.cursor = 0
    const html = renderToStaticMarkup(<ContractsPage />)
    expect(html).toContain('Plantillas')
    expect(html).toContain('Editor de plantilla')
    state.selectTab?.('plantillas')
    expect(state.navigate).toHaveBeenCalledWith({ to: '/contratos', search: { tab: 'plantillas' } })
    state.tab = undefined
    state.cursor = 0
    expect(renderToStaticMarkup(<ContractsPage />)).not.toContain('Editor de plantilla')
  })

  it('lists contracted jobs with links to their contract and job', () => {
    state.tab = 'trabajos'
    const html = renderToStaticMarkup(<ContractsPage />)
    expect(state.queries.map((key) => key[0])).toEqual(['contract-jobs'])
    expect(html).toContain('href="/contratos/contract-1#job-1"')
    expect(html).toContain('Pendiente de configurar')
    state.selectTab?.('contratos')
    expect(state.navigate).toHaveBeenCalledWith({ to: '/contratos', search: {} })
  })

  it('shows the real lifecycle label for every persisted state', () => {
    state.statuses = ['draft', 'active', 'paused', 'expired', 'canceled']
    const html = renderToStaticMarkup(<ContractsPage />)
    const mobile =
      html.match(/<ul aria-label="Contratos de servicio"[^>]*>[\s\S]*?<\/ul>/)?.[0] ?? ''
    const desktop =
      html.match(/<table aria-label="Contratos de servicio">[\s\S]*?<\/table>/)?.[0] ?? ''
    for (const projection of [mobile, desktop]) {
      for (const label of ['Borrador', 'Activo', 'Pausado', 'Caducado', 'Cancelado']) {
        expect(projection.match(new RegExp(`>${label}<`, 'g'))).toHaveLength(1)
      }
    }
    expect(html).not.toContain('>Inactivo<')
  })

  it('lists contracts in a table with signature status and an action menu per row', () => {
    state.statuses = ['draft', 'active']
    const html = renderToStaticMarkup(<ContractsPage />)
    expect(html).toContain('<table aria-label="Contratos de servicio">')
    for (const heading of ['Contrato', 'Cliente', 'Estado', 'Firma', 'Importe', 'Facturación']) {
      expect(html).toContain(`<th>${heading}</th>`)
    }
    expect(html).toContain('aria-label="Personalizar columnas de contratos"')
    expect(html).toContain('>Acciones</span>')
    const table = html.match(/<table aria-label="Contratos de servicio">[\s\S]*?<\/table>/)?.[0]
    expect(table?.match(/Pendiente de firma/g)).toHaveLength(2)
    expect(html).toContain('href="/contratos/contract-0"')
    expect(html).toContain('aria-label="Acciones de Contrato 0"')
    expect(html).toContain('aria-label="Acciones de Contrato 1"')
    state.rows[1]?.()
    expect(state.navigate).toHaveBeenCalledWith({
      to: '/contratos/$contractId',
      params: { contractId: 'contract-1' },
    })
  })

  it('resets pagination and uses a distinct server query when filtering by status', async () => {
    state.statuses = ['active']
    const render = () => {
      state.cursor = 0
      return renderToStaticMarkup(<ContractsPage />)
    }
    render()
    state.actions.get('Siguiente')?.()
    render()
    expect(state.queries.at(-1)).toEqual(['service-contracts', 'tenant', 1, 'all'])
    for (const status of ['inactive', 'active', 'all']) {
      state.filters.get('Estado del contrato')?.(status)
      render()
      expect(state.queries.at(-1)).toEqual(['service-contracts', 'tenant', 0, status])
      await state.queryFn?.()
      expect(state.loadContracts).toHaveBeenLastCalledWith('tenant', 0, status, undefined)
    }
  })

  it('combines date and state filters under the current tenant and resets pagination', async () => {
    state.statuses = ['active']
    const render = () => {
      state.cursor = 0
      return renderToStaticMarkup(<ContractsPage />)
    }
    render()
    state.filters.get('Estado del contrato')?.('active')
    render()
    state.actions.get('Siguiente')?.()
    render()
    state.filters.get('Vencimiento')?.('expired')
    render()
    const window = { kind: 'expired', before: todayInMadrid() }
    expect(state.queries.at(-1)).toEqual(['service-contracts', 'tenant', 0, 'active', window])
    await state.queryFn?.()
    expect(state.loadContracts).toHaveBeenLastCalledWith('tenant', 0, 'active', window)
  })

  it('renders contract rows with their next collection date and handles unscheduled collections', () => {
    state.statuses = ['active', 'paused']
    state.collections = [{ due_on: '2026-12-15', source: 'invoice', is_overdue: false }, null]
    const html = renderToStaticMarkup(<ContractsPage />)
    expect(html).toContain('<table aria-label="Contratos de servicio">')
    for (const heading of [
      'Contrato',
      'Cliente',
      'Estado',
      'Firma',
      'Importe',
      'Facturación',
      'Próximo cobro',
    ]) {
      expect(html).toContain(`<th>${heading}</th>`)
    }
    expect(html).toContain('aria-label="Personalizar columnas de contratos"')
    expect(html).toContain('>Acciones</span>')
    const rows = html.match(/<tr>.*?<\/tr>/g) ?? []
    // Header row, two contract rows, and the totals footer row.
    expect(rows).toHaveLength(4)
    expect(rows[1]).toContain('Contrato 0')
    expect(rows[1]).toContain('15/12/2026')
    expect(rows[1]).toContain('Pendiente de cobro')
    expect(rows[2]).toContain('Contrato 1')
    expect(rows[2]).toContain('Sin cobro programado')
    expect(rows[3]).toContain('Total')
    expect(html).toContain('aria-label="Acciones de Contrato 0"')
  })
})
