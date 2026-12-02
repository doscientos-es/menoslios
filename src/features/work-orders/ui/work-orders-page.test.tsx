import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkSearch } from '../domain/work-search'
import { WorkOrdersPage } from './work-orders-page'

const state = vi.hoisted(() => ({
  search: {} as WorkSearch,
  navigate: vi.fn(),
  clearFilters: undefined as (() => void) | undefined,
  queries: [] as unknown[][],
  role: 'admin',
  staff: true,
  selectTab: undefined as ((key: string) => void) | undefined,
}))
vi.mock('@doscientos/ui', () => {
  const Container = ({ children }: { children: ReactNode }) => <div>{children}</div>
  return {
    Button: ({ children, onPress }: { children: ReactNode; onPress: () => void }) => {
      if (children === 'Limpiar filtros') state.clearFilters = onPress
      return <button>{children}</button>
    },
    PageHeader: Container,
    PageHeaderDescription: Container,
    PageHeaderHeading: Container,
    PageHeaderTitle: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
    Skeleton: () => null,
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
  useSearch: () => state.search,
  useNavigate: () => state.navigate,
  Link: ({
    to,
    search,
    children,
  }: {
    to: string
    search?: Record<string, string>
    children: ReactNode
  }) => <a href={search ? to + '?' + new URLSearchParams(search).toString() : to}>{children}</a>,
}))
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => {
    state.queries.push(queryKey)
    return {
      data: queryKey[0] === 'work-orders' ? { items: [], count: 0, pageSize: 20 } : [],
      isSuccess: true,
    }
  },
}))
vi.mock('@/features/auth', () => ({
  can: (role: string) => role === 'admin',
  useSession: () => ({ role: state.role }),
}))
vi.mock('@/features/product-modules', () => ({ useStaffModule: () => state.staff }))
vi.mock('@/features/visits', () => ({
  AgendaPage: () => <h2>Planificación compartida TEST</h2>,
  ReportReviewInbox: () => <h2>Revisión TEST</h2>,
  ReportReviewTabLabel: () => <>Partes por revisar</>,
}))
vi.mock('@/features/work-teams', () => ({
  workTeamLabel: vi.fn(),
  workTeamsQuery: () => ({ queryKey: ['teams'] }),
}))
vi.mock('@/shared/store/store', () => ({
  useTenantData: () => ({ tenant: { id: 'tenant' }, clients: [] }),
}))
vi.mock('@/shared/ui/form', () => ({ SelectField: () => null }))
vi.mock('@/shared/ui/page-states', () => ({
  EmptyPanel: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))
vi.mock('../application/work-order-actions', () => ({ listWorkOrders: vi.fn() }))

beforeEach(() => {
  vi.clearAllMocks()
  state.queries = []
  state.role = 'admin'
  state.staff = true
  state.clearFilters = undefined
  state.search = {
    view: 'calendar',
    date: '2026-11-13',
    period: 'week',
    team: 'unassigned',
    estado: 'completed',
    pagina: 2,
  }
})

describe('unified work module', () => {
  it('opens the calendar tab without an explicit section in the URL', () => {
    state.search = {}
    const html = renderToStaticMarkup(<WorkOrdersPage />)
    expect(html).toContain('>Calendario de visitas<')
    expect(html).toContain('Planificación compartida TEST')
    expect(html).not.toContain('Revisión TEST')
  })

  it.each([
    ['planificacion', 'Planificación compartida TEST'],
    ['revision', 'Revisión TEST'],
    ['anteriores', 'Gestionar equipos'],
  ] as const)('shows only the selected section for %s', (tab, content) => {
    state.search.tab = tab
    const html = renderToStaticMarkup(<WorkOrdersPage />)
    expect(html).toContain(content)
    for (const other of ['Planificación compartida TEST', 'Revisión TEST']) {
      if (other !== content) expect(html).not.toContain(other)
    }
    expect(html).toContain('Partes por revisar')
    expect(html).not.toContain('Trabajos contratados')
    expect(html).toContain('Trabajos anteriores')
    expect(html.match(/<h1>Planificación<\/h1>/g)).toHaveLength(1)
    expect(html).not.toContain('Organiza conjuntamente las visitas')
    expect(html).not.toContain('Consulta y termina los registros del modelo anterior')
    if (tab !== 'anteriores') expect(state.queries).toEqual([])
  })

  it('links to team availability only when access and the staff module are active', () => {
    state.search = { date: '2026-11-13', team: 'north' }
    let html = renderToStaticMarkup(<WorkOrdersPage />)
    expect(html).toContain('Disponibilidad del equipo')
    expect(html).toContain(
      'href="/trabajadores?vista=calendario&amp;fecha=2026-11-13&amp;equipo=north"',
    )
    state.search.technician = 'ana'
    html = renderToStaticMarkup(<WorkOrdersPage />)
    expect(html).toContain(
      'href="/trabajadores?vista=calendario&amp;fecha=2026-11-13&amp;persona=ana"',
    )
    state.staff = false
    expect(renderToStaticMarkup(<WorkOrdersPage />)).not.toContain('Disponibilidad del equipo')
    state.staff = true
    state.role = 'user'
    expect(renderToStaticMarkup(<WorkOrdersPage />)).not.toContain('Disponibilidad del equipo')
  })

  it('preserves planning and historical filters when switching sections', () => {
    renderToStaticMarkup(<WorkOrdersPage />)
    state.selectTab?.('revision')
    const navigation = state.navigate.mock.calls.at(-1)?.[0] as {
      search: (previous: WorkSearch) => WorkSearch
    }
    expect(navigation.search(state.search)).toEqual({ ...state.search, tab: 'revision' })
  })

  it('does not expose report review to non-admin users', () => {
    state.role = 'user'
    state.search.tab = 'revision'
    const html = renderToStaticMarkup(<WorkOrdersPage />)
    expect(html).not.toContain('Partes por revisar')
    expect(html).not.toContain('Revisión TEST')
    expect(html).toContain('Planificación compartida TEST')
  })

  it('clears only historical filters without resetting calendar planning', () => {
    state.search.tab = 'anteriores'
    renderToStaticMarkup(<WorkOrdersPage />)
    state.clearFilters?.()
    const navigation = state.navigate.mock.calls.at(-1)?.[0] as {
      search: (previous: WorkSearch) => WorkSearch
    }
    expect(navigation.search(state.search)).toEqual({
      view: 'calendar',
      date: '2026-11-13',
      period: 'week',
      team: 'unassigned',
      tab: 'anteriores',
      equipo: undefined,
      estado: undefined,
      pagina: undefined,
    })
    expect(state.queries.find((key) => key[0] === 'work-orders')).toEqual([
      'work-orders',
      'tenant',
      2,
      { equipo: undefined, estado: 'completed' },
    ])
  })
})
