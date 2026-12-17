import type { ReactNode } from 'react'
import type * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ScheduledPayment } from '@/features/ledger/domain/payment-calendar'
import type { WorkPlanningSearch } from '@/shared/domain/work-planning-search'
import type { CalendarEvent, CalendarEventChange } from '@/shared/lib/event-calendar'

import type { VisitSummary } from '../application/visit-actions'
import type { TravelRoute } from '../domain/agenda-travel-review'
import { AgendaPage } from './agenda-page'

const mocks = vi.hoisted(() => ({
  stateIndex: 0,
  open: false,
  valid: false,
  setOpen: vi.fn(),
  create: vi.fn(),
  replan: vi.fn(),
  replanContract: vi.fn(),
  invalidate: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  navigate: vi.fn(),
  search: {} as WorkPlanningSearch,
  visits: [] as VisitSummary[],
  plans: [] as Array<{
    id: string
    title: string
    planned_start_at: string
    planned_end_at: string | null
    planned_all_day: boolean
    work_team_id: string | null
    responsible_user_id: string | null
  }>,
  listPlanning: vi.fn(),
  timedPlans: [] as Array<{
    id: string
    title: string
    planned_start_at: string
    planned_end_at: string | null
    planned_all_day: boolean
    work_team_id: string | null
    responsible_user_id: string | null
  }>,
  payments: [] as ScheduledPayment[],
  paymentsQuery: undefined as { enabled: boolean; queryFn: () => unknown } | undefined,
  listPayments: vi.fn(),
  queryVisits: undefined as undefined | (() => unknown),
  selectedVisitId: null as string | null,
  role: 'admin',
  activeTenantId: 'tenant-1',
  knownClients: [] as { id: string; name: string; address?: string }[],
  locations: [] as { id: string; name: string; address: string; timezone: string }[],
  locationChoices: [] as { value: string; label: string }[],
  visitsLoaded: false,
  wide: true,
  visitsFetching: false,
  setSelected: vi.fn(),
  setReplanning: vi.fn(),
  replanning: null as VisitSummary | null,
  cancelReplan: undefined as (() => void) | undefined,
  setPending: vi.fn(),
  change: undefined as undefined | ((change: CalendarEventChange) => void),
  click: undefined as undefined | ((item: CalendarEvent) => void),
  events: [] as CalendarEvent[],
  queryKeys: [] as unknown[][],
  calendarIds: [] as string[],
  fields: new Map<string, (value: string) => void>(),
  calendarView: undefined as string | undefined,
  calendarValue: undefined as Date | undefined,
  calendarShowInstructions: undefined as boolean | undefined,
  buttons: new Map<string, () => void>(),
  dialog: null as null | { open: boolean; isDirty: boolean; onSubmit: () => void },
}))

vi.mock('./agenda-viewport', () => ({ useWidePlanningViewport: () => mocks.wide }))

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof React>()
  return {
    ...actual,
    useState: (initial: unknown) => {
      const index = mocks.stateIndex++
      if (index === 0) return [mocks.selectedVisitId, mocks.setSelected]
      if (index === 1) return [mocks.open, mocks.setOpen]
      if (index === 3 && mocks.valid) return ['client-1', vi.fn()]
      if (index === 5 && mocks.valid) return ['Revisión', vi.fn()]
      if (index === 12)
        return [
          mocks.replanning,
          (visit: VisitSummary | null) => {
            mocks.replanning = visit
            mocks.setReplanning(visit)
          },
        ]
      if (index === 14) return [{}, mocks.setPending]
      return actual.useState(initial)
    },
  }
})

vi.mock('@doscientos/ui', () => {
  const Container = ({ children }: { children: ReactNode }) => <div>{children}</div>
  return {
    Button: ({
      children,
      onPress,
      'aria-label': ariaLabel,
    }: {
      children: ReactNode
      onPress?: (event: { target: HTMLElement }) => void
      'aria-label'?: string
    }) => {
      const press = () => onPress?.({ target: { focus: vi.fn() } as unknown as HTMLElement })
      if (ariaLabel && onPress) mocks.buttons.set(ariaLabel, press)
      if (typeof children === 'string' && onPress) mocks.buttons.set(children, press)
      if (Array.isArray(children) && onPress) mocks.buttons.set(String(children[1]), press)
      return <button aria-label={ariaLabel}>{children}</button>
    },
    DropdownMenuTrigger: Container,
    DropdownMenuContent: Container,
    DropdownMenuItem: ({
      children,
      textValue,
      onAction,
    }: {
      children: ReactNode
      textValue: string
      onAction: () => void
    }) => {
      mocks.buttons.set(textValue, onAction)
      return <button>{children}</button>
    },
    Input: ({
      'aria-label': label,
      onChange,
    }: {
      'aria-label': string
      onChange: (event: { target: { value: string } }) => void
    }) => {
      mocks.fields.set(label, (value) => onChange({ target: { value } }))
      return <input aria-label={label} />
    },
    Card: Container,
    CardContent: Container,
    CardHeader: Container,
    CardTitle: Container,
    Popover: ({ trigger, children }: { trigger: ReactNode; children: ReactNode }) => (
      <>
        {trigger}
        {children}
      </>
    ),
    toast: { success: mocks.success, error: mocks.error },
  }
})
vi.mock('@/shared/ui/event-calendar', () => ({
  EventCalendar: ({
    view,
    value,
    items,
    onItemClick,
    onItemChange,
    showInstructions,
  }: {
    view: string
    value: Date
    items: CalendarEvent[]
    onItemClick: (item: CalendarEvent) => void
    onItemChange?: (change: CalendarEventChange) => void
    showInstructions?: boolean
  }) => {
    mocks.calendarView = view
    mocks.calendarValue = value
    mocks.calendarShowInstructions = showInstructions
    mocks.calendarIds = items.map((item) => item.id)
    mocks.events = items
    mocks.change = onItemChange
    mocks.click = onItemClick
    return <div>Calendario de trabajos</div>
  },
}))
vi.mock('@/shared/ui/calendar-details-dialog', () => ({
  CalendarDetailsDialog: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))
vi.mock('@tanstack/react-query', () => ({
  queryOptions: (options: unknown) => options,
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
  useQuery: ({
    queryKey,
    queryFn,
    enabled,
  }: {
    queryKey: unknown[]
    queryFn?: () => unknown
    enabled?: boolean
  }) => {
    mocks.queryKeys.push(queryKey)
    if (queryKey[0] === 'office-visits' && queryKey[2] !== 'resolution') mocks.queryVisits = queryFn
    if (queryKey[0] === 'payment-calendar' && queryFn)
      mocks.paymentsQuery = { enabled: enabled ?? false, queryFn }
    return {
      isSuccess:
        (queryKey[0] === 'office-visits' && mocks.visitsLoaded) ||
        queryKey[0] === 'payment-calendar',
      isFetching: queryKey[0] === 'office-visits' && mocks.visitsFetching,
      data:
        queryKey[0] === 'work-target-options'
          ? { locations: mocks.locations }
          : queryKey[0] === 'office-visits'
            ? mocks.visits
            : queryKey[0] === 'work-plans-all-day'
              ? mocks.plans
              : queryKey[0] === 'payment-calendar'
                ? mocks.payments
                : queryKey[0] === 'work-plans-timed'
                  ? mocks.timedPlans
                  : [],
    }
  },
}))
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mocks.navigate,
  useSearch: () => mocks.search,
}))
vi.mock('@/features/auth', () => ({
  can: (role: string, permission: string) => permission !== 'calendar:global' || role === 'admin',
  useSession: () => ({ tenantId: mocks.activeTenantId, userId: 'user-1', role: mocks.role }),
}))
vi.mock('@/features/ledger/application/payment-calendar-actions', () => ({
  loadScheduledPaymentsForPeriod: mocks.listPayments,
}))
vi.mock('./report-review-inbox', () => ({ ReportReviewInbox: () => null }))
vi.mock('@/features/clients/ui/related-record-creation', () => ({
  RelatedCreateButton: () => null,
  useRelatedRecordCreation: () => ({
    pending: false,
    status: null,
    allowed: false,
    creating: false,
    dialogs: null,
    start: vi.fn(),
  }),
}))
vi.mock('@/shared/store/store', () => ({
  useTenantData: () => ({
    tenant: { id: 'tenant-1' },
    clients: mocks.knownClients.map((client) => ({ address: '', ...client })),
  }),
}))
vi.mock('@/features/work-orders/application/work-order-actions', () => ({
  loadWorkTargetOptions: vi.fn(),
  listAllDayWorkPlans: vi.fn(),
  listTimedWorkPlans: vi.fn(),
}))
vi.mock('../application/visit-actions', () => ({
  createServiceVisit: mocks.create,
  replanServiceVisit: mocks.replan,
  replanContractDay: mocks.replanContract,
  listPlanningVisits: mocks.listPlanning,
  listTechnicians: vi.fn(),
  transitionServiceVisit: vi.fn(),
}))
vi.mock('@/shared/ui/form', () => {
  const Field = ({
    label,
    onChange,
    options,
  }: {
    label: string
    onChange: (value: string) => void
    options?: { value: string; label: string }[]
  }) => {
    mocks.fields.set(label, onChange)
    if (label === 'Ubicación') mocks.locationChoices = options ?? []
    return <span>{label}</span>
  }
  return { SelectField: Field, TextField: Field }
})
vi.mock('@/shared/ui/form-drawer', () => ({
  FormDrawer: (props: {
    open: boolean
    isDirty: boolean
    onSubmit: () => void
    children: ReactNode
  }) => {
    mocks.dialog = props
    return props.open ? <dialog open>{props.children}</dialog> : null
  },
}))
vi.mock('./visit-replan-form', () => ({
  VisitReplanForm: ({ onCancel, focusOnOpen }: { onCancel: () => void; focusOnOpen: boolean }) => {
    mocks.cancelReplan = onCancel
    return <p data-focus-on-open={focusOnOpen}>Editar fecha y hora de la visita</p>
  },
}))
vi.mock('./visit-report-editor', () => ({ VisitReportEditor: () => null }))
vi.mock('./batch-work-sheets', () => ({ BatchWorkSheets: () => null }))
vi.mock('./agenda-travel-review', () => ({
  AgendaTravelReview: ({
    date,
    routes,
    disabled,
  }: {
    date: string
    routes: TravelRoute[]
    disabled: boolean
  }) => (
    <button disabled={disabled} data-date={date}>
      Revisar traslados: {routes.flatMap(({ stops }) => stops.map(({ id }) => id)).join(', ')}
    </button>
  ),
}))

function render(global = false) {
  mocks.stateIndex = 0
  return renderToStaticMarkup(<AgendaPage global={global} />)
}

describe('AgendaPage: nueva visita', () => {
  beforeEach(() => {
    mocks.open = false
    mocks.valid = false
    mocks.search = {}
    mocks.calendarView = undefined
    mocks.calendarValue = undefined
    mocks.calendarShowInstructions = undefined
    mocks.visits = []
    mocks.plans = []
    mocks.timedPlans = []
    mocks.payments = []
    mocks.paymentsQuery = undefined
    mocks.selectedVisitId = null
    mocks.replanning = null
    mocks.cancelReplan = undefined
    mocks.role = 'admin'
    mocks.activeTenantId = 'tenant-1'
    mocks.knownClients = []
    mocks.locations = []
    mocks.locationChoices = []
    mocks.visitsLoaded = false
    mocks.wide = true
    mocks.queryVisits = undefined
    mocks.visitsFetching = false
    mocks.change = undefined
    mocks.click = undefined
    mocks.events = []
    mocks.queryKeys = []
    mocks.calendarIds = []
    mocks.fields.clear()
    mocks.buttons.clear()
    mocks.dialog = null
    vi.clearAllMocks()
    mocks.create.mockResolvedValue('visit-1')
    mocks.replan.mockResolvedValue(undefined)
    mocks.replanContract.mockResolvedValue(undefined)
    mocks.invalidate.mockResolvedValue(undefined)
  })

  it('opens the global calendar on mobile and plots registered and pending payments on their due dates', () => {
    mocks.wide = false
    mocks.search = { date: '2026-11-13' }
    const payment: ScheduledPayment = {
      id: 'one',
      tenant_id: 'tenant-1',
      concept: 'Factura de prueba',
      supplier: 'TEST',
      status: 'paid',
      due_date: '2026-11-13',
      paid_on: '2026-11-14',
      amount_cents: 500,
      vat_rate: 21,
      category: '',
      ledger_entry_id: 'ledger-1',
    }
    mocks.payments = [
      payment,
      { ...payment, id: 'two', status: 'pending', paid_on: null, ledger_entry_id: null },
      { ...payment, id: 'three', status: 'cancelled', paid_on: null, ledger_entry_id: null },
    ]
    const html = render(true)
    expect(html).toContain('Calendario de trabajos')
    expect(html).not.toContain('Por resolver')
    expect(mocks.buttons.has('Reprogramar varias visitas')).toBe(false)
    expect(mocks.calendarView).toBe('day')
    expect(mocks.paymentsQuery?.enabled).toBe(true)
    void mocks.paymentsQuery?.queryFn()
    expect(mocks.listPayments).toHaveBeenCalledWith('tenant-1', '2026-11-13', '2026-11-13')
    expect(mocks.events).toHaveLength(2)
    expect(mocks.events[0]).toMatchObject({
      id: 'payment:one',
      title: 'Pago registrado · Factura de prueba',
      start: new Date(2026, 10, 13),
      end: new Date(2026, 10, 14),
      allDay: true,
      editable: false,
    })
    expect(mocks.events[1]?.title).toMatch(/^Pago (previsto|vencido) · /)
    mocks.buttons.get('Periodo siguiente')?.()
    expect(mocks.navigate).toHaveBeenLastCalledWith({
      to: '/calendario',
      search: { date: '2026-11-14', period: 'day' },
      replace: false,
    })
  })

  it('shows timed work once, leaving separate visits visible when their order is already represented', () => {
    mocks.search = { date: '2026-11-13', period: 'day' }
    const plan = {
      id: 'linked',
      title: 'Trabajo con hora',
      planned_start_at: '2026-11-13T08:15:00Z',
      planned_end_at: null,
      planned_all_day: false,
      work_team_id: null,
      responsible_user_id: null,
    }
    const visit: VisitSummary = {
      id: 'visit-one',
      work_order_id: 'linked',
      title: 'Visita vinculada',
      client_name: 'TEST',
      location_name: '',
      address: '',
      timezone: 'Europe/Madrid',
      status: 'scheduled',
      priority: 'normal',
      notes: '',
      updated_at: 'version',
      scheduled_start_at: '2026-11-13T09:00:00Z',
      scheduled_end_at: '2026-11-13T10:00:00Z',
    }
    mocks.timedPlans = [plan, { ...plan, id: 'other' }]
    mocks.visits = [visit, { ...visit, id: 'visit-two' }]
    render(true)
    expect(mocks.calendarIds).toEqual(['work-plan:other', 'visit-one', 'visit-two'])
    expect(mocks.events[0]).toMatchObject({
      title: 'Trabajo con hora · Sin hora de fin',
      start: new Date(2026, 10, 13, 9, 15),
      editable: false,
    })
  })

  it('does not request or leak payment data in legacy planning, as a worker or in another tenant', () => {
    mocks.payments = [{ id: 'secret', concept: 'Confidencial' } as ScheduledPayment]
    const forbidden = [
      { global: false, role: 'admin', tenant: 'tenant-1' },
      { global: true, role: 'user', tenant: 'tenant-1' },
      { global: true, role: 'admin', tenant: 'tenant-other' },
    ]
    for (const { global, role, tenant } of forbidden) {
      mocks.role = role
      mocks.activeTenantId = tenant
      expect(render(global)).not.toContain('Confidencial')
      expect(mocks.paymentsQuery?.enabled).toBe(false)
      void mocks.paymentsQuery?.queryFn()
    }
    expect(mocks.listPayments).not.toHaveBeenCalled()
  })

  it('opens all-day operations as work details, not as a visit to replan', () => {
    mocks.plans = [
      {
        id: 'work-1',
        title: 'Obra sin horario',
        planned_start_at: '2026-11-13T00:00:00.000Z',
        planned_end_at: null,
        planned_all_day: true,
        work_team_id: null,
        responsible_user_id: null,
      },
    ]
    render()
    const plan = mocks.events.find((event) => event.id === 'work-plan:work-1')
    expect(plan).toMatchObject({ title: 'Obra sin horario', allDay: true })
    if (!plan) throw new Error('Missing work plan')
    mocks.click?.(plan)
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/trabajos/$workOrderId',
      params: { workOrderId: 'work-1' },
      search: { seccion: 'planificacion' },
    })
    expect(mocks.setReplanning).not.toHaveBeenCalled()
  })

  it('opens a daily list on narrow viewports and preserves an explicitly shared calendar or desktop default', () => {
    mocks.wide = false
    mocks.search = { date: '2026-11-13' }
    const mobile = render()
    expect(mobile).toContain('aria-label="Visitas del día"')
    expect(mobile).not.toContain('Calendario de trabajos')
    expect(mobile.indexOf('Visitas del día')).toBeLessThan(mobile.indexOf('Por resolver'))
    expect(
      mocks.queryKeys.some(
        (key) =>
          key[0] === 'office-visits' && key.slice(2, 4).join('/') === '2026-11-13/2026-11-13',
      ),
    ).toBe(true)
    mocks.search = { date: '2026-11-13', view: 'calendar', period: 'week' }
    expect(render()).toContain('Calendario de trabajos')
    expect(mocks.calendarView).toBe('week')
    mocks.wide = true
    mocks.search = { date: '2026-11-13' }
    expect(render()).toContain('Calendario de trabajos')
    expect(mocks.calendarView).toBe('month')
  })

  it('keeps team filters while surfacing actionable overlaps with another team and confirmed unassigned rows', () => {
    mocks.wide = false
    mocks.visitsLoaded = true
    const fixture: VisitSummary = {
      id: 'first',
      title: 'Revisión tarde',
      client_name: 'Cliente',
      location_name: '',
      address: '',
      timezone: 'Europe/Madrid',
      scheduled_start_at: '2026-11-13T10:30:00Z',
      scheduled_end_at: '2026-11-13T12:00:00Z',
      status: 'scheduled',
      assigned_user_id: 'owner',
      assigned_user_name: 'Responsable',
      work_team_id: 'equipo-1',
      work_team_name: 'Equipo 1',
      priority: 'normal',
      notes: '',
      updated_at: 'initial',
    }
    mocks.visits = [
      fixture,
      {
        ...fixture,
        id: 'second',
        title: 'Consulta mañana',
        work_team_id: 'equipo-2',
        scheduled_start_at: '2026-11-13T10:00:00Z',
        scheduled_end_at: '2026-11-13T11:00:00Z',
      },
      {
        ...fixture,
        id: 'unassigned',
        title: 'Sin responsable',
        assigned_user_id: null,
        assigned_user_name: '',
        work_team_id: null,
        work_team_name: '',
        scheduled_start_at: '2026-11-13T07:30:00Z',
        scheduled_end_at: '2026-11-13T08:30:00Z',
      },
    ]
    mocks.search = { date: '2026-11-13' }
    const all = render()
    expect(all.indexOf('Sin responsable')).toBeLessThan(all.indexOf('Consulta mañana'))
    expect(all).toContain('Asignar visita')
    mocks.stateIndex = 0
    mocks.search = { date: '2026-11-13', team: 'equipo-1' }
    const filtered = render()
    expect(filtered).toContain('Solape de horario · Consulta mañana')
    expect(filtered).toContain('aria-label="Ver visita solapada: Consulta mañana"')
    expect(filtered).not.toContain('Sin responsable')
    expect(filtered).not.toContain('Asignar visita')
  })

  it('checks the next day for midnight overlaps without listing visits outside the day', () => {
    mocks.wide = false
    mocks.visitsLoaded = true
    mocks.search = { date: '2026-11-13' }
    const fixture: VisitSummary = {
      id: 'late',
      title: 'Visita nocturna',
      client_name: 'Cliente',
      location_name: '',
      address: '',
      timezone: 'Europe/Madrid',
      scheduled_start_at: '2026-11-13T22:00:00Z',
      scheduled_end_at: '2026-11-14T01:00:00Z',
      status: 'scheduled',
      assigned_user_id: 'owner',
      assigned_user_name: 'Responsable',
      work_team_id: null,
      work_team_name: '',
      priority: 'normal',
      notes: '',
      updated_at: 'initial',
    }
    mocks.visits = [
      fixture,
      {
        ...fixture,
        id: 'tomorrow',
        title: 'Visita del día siguiente',
        scheduled_start_at: '2026-11-14T00:00:00Z',
        scheduled_end_at: '2026-11-14T02:00:00Z',
      },
    ]
    const html = render()
    mocks.queryVisits?.()
    expect(mocks.listPlanning).toHaveBeenCalledWith('tenant-1', '2026-11-12', '2026-11-14', null)
    expect(html).toContain('Solape de horario · Visita del día siguiente')
    expect(html).not.toContain('>Visita del día siguiente</p>')
  })

  it('only mounts the upcoming resolution queue for a company admin', () => {
    const office = render()
    expect(office).toContain('aria-label="Por resolver"')
    expect(office).toContain('id="agenda-por-resolver"')
    expect(mocks.buttons.has('Reprogramar varias visitas')).toBe(true)
    expect(
      mocks.queryKeys.some((key) => key[0] === 'office-visits' && key[2] === 'resolution'),
    ).toBe(true)
    mocks.queryKeys = []
    mocks.role = 'user'
    mocks.buttons.clear()
    expect(render()).not.toContain('aria-label="Por resolver"')
    expect(mocks.buttons.has('Reprogramar varias visitas')).toBe(false)
    expect(
      mocks.queryKeys.some((key) => key[0] === 'office-visits' && key[2] === 'resolution'),
    ).toBe(false)
  })

  it('uses already-scoped visits for the chosen day regardless of filters, only for the active admin', () => {
    const origin: VisitSummary = {
      id: 'first',
      title: 'Revisión uno',
      client_name: 'Cliente',
      location_name: '',
      address: 'Dirección privada',
      timezone: 'Europe/Madrid',
      scheduled_start_at: '2026-11-13T08:00:00Z',
      scheduled_end_at: '2026-11-13T09:00:00Z',
      status: 'scheduled',
      assigned_user_id: 'tech-1',
      assigned_user_name: 'Responsable',
      priority: 'normal',
      notes: '',
      updated_at: 'initial',
    }
    mocks.search = { date: '2026-11-13', q: 'No coincide con ninguna visita' }
    mocks.visits = [
      origin,
      { ...origin, id: 'second' },
      {
        ...origin,
        id: 'different-day',
        scheduled_start_at: '2026-11-12T08:00:00Z',
        scheduled_end_at: '2026-11-12T09:00:00Z',
      },
    ]
    mocks.visitsLoaded = true
    expect(render()).toContain('<button data-date="2026-11-13">Revisar traslados: first, second')
    mocks.visitsFetching = true
    expect(render()).toContain('<button disabled="" data-date="2026-11-13">Revisar traslados:')
    mocks.activeTenantId = 'different-company'
    expect(render()).not.toContain('Revisar traslados')
    mocks.activeTenantId = 'tenant-1'
    mocks.role = 'user'
    expect(render()).not.toContain('Revisar traslados')
  })

  it('offers single-occurrence changes only to an admin and only on scheduled series visits', () => {
    const rows = [
      { id: 'series', status: 'scheduled', contract_occurrence_on: '2026-11-13' },
      { id: 'omitted', status: 'skipped', contract_occurrence_on: '2026-11-13' },
      { id: 'single', status: 'scheduled' },
    ] as const
    mocks.search = { view: 'list', period: 'day', date: '2026-11-13' }
    mocks.visits = rows.map((row) => ({
      title: row.id,
      client_name: 'Cliente',
      location_name: '',
      address: '',
      timezone: 'Europe/Madrid',
      scheduled_start_at: '2026-11-13T08:00:00Z',
      scheduled_end_at: '2026-11-13T09:00:00Z',
      priority: 'normal',
      notes: '',
      updated_at: 'initial',
      ...row,
    }))
    const html = render()
    expect(html.match(/>Mover esta visita</g)).toHaveLength(1)
    expect(html.match(/>Omitir esta visita</g)).toHaveLength(1)
    expect(html).toContain('Omitida')
    mocks.role = 'user'
    expect(render()).not.toMatch(/Mover esta visita|Omitir esta visita/)
  })

  it('offers a repeat draft only to the active office tenant and never writes when opening', () => {
    mocks.search = { view: 'list', period: 'day', date: '2026-11-13' }
    mocks.knownClients = [{ id: 'client-1', name: 'Cliente' }]
    mocks.visitsLoaded = true
    mocks.visits = [
      {
        id: 'standalone',
        title: 'Revisión',
        client_name: 'Cliente',
        location_name: 'Centro',
        address: '',
        timezone: 'Europe/Madrid',
        scheduled_start_at: '2026-11-13T08:00:00Z',
        scheduled_end_at: '2026-11-13T09:00:00Z',
        priority: 'urgent',
        status: 'completed',
        notes: 'Instrucciones anteriores',
        updated_at: 'initial',
        repeatTarget: { clientId: 'client-1', locationId: 'centre' },
      },
    ]
    expect(render()).toContain('Repetir visita')
    mocks.buttons.get('Repetir visita')?.()
    expect(mocks.setOpen).toHaveBeenCalledWith(true)
    expect(mocks.create).not.toHaveBeenCalled()
    mocks.activeTenantId = 'another'
    expect(render()).not.toContain('Repetir visita')
    mocks.activeTenantId = 'tenant-1'
    mocks.role = 'user'
    expect(render()).not.toContain('Repetir visita')
  })

  it('muestra la agenda sin el formulario y lo abre mediante el botón', () => {
    const html = render()
    expect(html).toContain('Nueva visita')
    expect(html).not.toContain('Lista de trabajos')
    expect(html).not.toContain('Consulta las visitas de contratos')
    expect(html).toContain('Calendario de trabajos')
    expect(mocks.buttons.has('Día')).toBe(true)
    expect(mocks.buttons.has('Semana')).toBe(true)
    expect(mocks.buttons.has('Mes')).toBe(true)
    for (const field of [
      'Fecha de referencia',
      'Técnico',
      'Equipo',
      'Estado',
      'Buscar cliente o centro',
    ]) {
      expect(mocks.fields.has(field)).toBe(true)
    }
    expect(html).not.toContain('Asunto')
    expect(mocks.dialog?.open).toBe(false)
    mocks.buttons.get('Nueva visita')?.()
    expect(mocks.setOpen).toHaveBeenCalledWith(true)

    mocks.open = true
    expect(render()).toContain('Asunto')
    expect(mocks.dialog?.open).toBe(true)
  })

  it('renders the calendar week for the date in the URL', () => {
    mocks.search = { view: 'calendar', date: '2026-06-10', period: 'week' }

    const html = render()
    expect(html).toContain('Calendario de trabajos')
    expect(html).not.toContain('No hay trabajos en este periodo con estos filtros')
    expect(mocks.calendarView).toBe('week')
    expect(mocks.calendarValue?.getDate()).toBe(10)
    expect(mocks.calendarShowInstructions).toBe(false)
  })

  it('propone la dirección principal y permite elegir otras ubicaciones sin ofrecer activos', () => {
    mocks.open = true
    mocks.valid = true
    mocks.knownClients = [{ id: 'client-1', name: 'Cliente', address: 'Calle del Cliente 10' }]
    mocks.locations = [
      { id: 'site', name: 'Almacén', address: 'Calle del Almacén', timezone: 'Europe/Madrid' },
    ]
    const html = render()
    expect(html).toContain('Ubicación')
    expect(html).toContain('Calle del Cliente 10')
    expect(mocks.locationChoices).toEqual([
      { value: '', label: 'Dirección principal' },
      { value: 'site', label: 'Almacén' },
    ])
    expect(html).not.toMatch(/piscina|activo|mediciones/i)
  })

  it('permite planificar sin ubicación si el cliente no tiene dirección principal', () => {
    mocks.open = true
    mocks.valid = true
    mocks.knownClients = [{ id: 'client-1', name: 'Cliente' }]
    const html = render()
    expect(html).toContain('Puedes planificar sin ubicación.')
    expect(mocks.locationChoices).toEqual([{ value: '', label: 'Sin ubicación' }])
  })

  it('defaults the calendar to a month and supports a day view', () => {
    mocks.search = { date: '2026-11-13' }
    render()
    expect(mocks.calendarView).toBe('month')
    expect(mocks.queryKeys.find((key) => key[0] === 'office-visits')?.slice(2, 4)).toEqual([
      '2026-10-26',
      '2026-12-06',
    ])
    mocks.search.period = 'day'
    render()
    expect(mocks.calendarView).toBe('day')
  })

  it('uses the same records, date range and filters in the list and calendar', () => {
    mocks.visits = [
      {
        id: 'visible',
        title: 'Cristales TEST',
        client_name: 'Oficinas TEST',
        location_name: 'Sede',
        address: 'Calle Ávila & 4',
        timezone: 'Europe/Madrid',
        scheduled_start_at: '2026-11-13T09:00:00Z',
        scheduled_end_at: '2026-11-13T10:00:00Z',
        status: 'scheduled',
        priority: 'normal',
        notes: '',
        updated_at: 'version',
        work_team_id: null,
      },
      {
        id: 'hidden',
        title: 'Otro TEST',
        client_name: 'Otro cliente',
        location_name: '',
        address: '',
        timezone: 'Europe/Madrid',
        scheduled_start_at: '2026-11-13T11:00:00Z',
        scheduled_end_at: '2026-11-13T12:00:00Z',
        status: 'completed',
        priority: 'normal',
        notes: '',
        updated_at: 'version',
      },
    ]
    mocks.search = {
      view: 'list',
      date: '2026-11-13',
      period: 'week',
      team: 'unassigned',
      status: 'scheduled',
      q: 'Oficinas',
    }
    const list = render()
    expect(list).toContain('Cristales TEST')
    expect(list).not.toContain('Otro TEST')
    expect(list).toContain('Reprogramar')
    expect(list).toContain('Ver parte')
    expect(list).toContain('destination=Calle+%C3%81vila+%26+4')
    expect(list).toContain('La dirección puede estar incompleta. Comprueba la localidad')
    expect(list).toContain('rel="noopener noreferrer"')
    const listQuery = mocks.queryKeys.find((key) => key[0] === 'office-visits')
    mocks.buttons.get('Calendario')?.()
    const navigation = mocks.navigate.mock.calls.at(-1)?.[0] as {
      to: string
      search: (previous: WorkPlanningSearch) => WorkPlanningSearch
    }
    expect(navigation.to).toBe('/trabajos')
    mocks.search = navigation.search(mocks.search)
    expect(mocks.search).toEqual({
      view: 'calendar',
      date: '2026-11-13',
      period: 'week',
      team: 'unassigned',
      status: 'scheduled',
      q: 'Oficinas',
    })
    render()
    const event = mocks.events[0]
    if (!event) throw new Error('Missing visit event')
    mocks.click?.(event)
    expect(mocks.setSelected).toHaveBeenCalledWith('visible')
    expect(mocks.setReplanning).toHaveBeenCalledWith(null)
    expect(mocks.replan).not.toHaveBeenCalled()
    mocks.selectedVisitId = 'visible'
    mocks.queryKeys = []
    const calendar = render()
    expect(mocks.calendarIds).toEqual(['visible'])
    expect(mocks.queryKeys.find((key) => key[0] === 'office-visits')).toEqual(listQuery)
    expect(listQuery?.slice(2, 4)).toEqual(['2026-11-09', '2026-11-15'])
    expect(calendar).toContain('Reprogramar')
    expect(calendar).toContain('Ver parte')
    expect(calendar).toContain('destination=Calle+%C3%81vila+%26+4')
    expect(calendar).toContain('La dirección puede estar incompleta. Comprueba la localidad')
    expect(calendar).not.toContain('Editar fecha y hora de la visita')

    mocks.buttons.get('Reprogramar')?.()
    expect(mocks.setReplanning).toHaveBeenLastCalledWith(mocks.visits[0])
    expect(render()).toContain('data-focus-on-open="true">Editar fecha y hora de la visita')

    mocks.cancelReplan?.()
    expect(mocks.setReplanning).toHaveBeenLastCalledWith(null)
    expect(render()).not.toContain('Editar fecha y hora de la visita')
    expect(mocks.replan).not.toHaveBeenCalled()
  })

  it('keeps the default month when switching views and moves one day in daily planning', () => {
    mocks.search = { date: '2026-11-13', period: 'day' }
    render()
    mocks.buttons.get('Periodo siguiente')?.()
    const navigation = mocks.navigate.mock.calls.at(-1)?.[0] as {
      search: (previous: WorkPlanningSearch) => WorkPlanningSearch
    }
    expect(navigation.search(mocks.search)).toMatchObject({ date: '2026-11-14', period: 'day' })
    mocks.search = { date: '2026-11-13', view: 'list' }
    mocks.queryKeys = []
    render()
    expect(mocks.queryKeys.find((key) => key[0] === 'office-visits')?.slice(2, 4)).toEqual([
      '2026-11-01',
      '2026-11-30',
    ])
    mocks.buttons.get('Calendario')?.()
    const switchView = mocks.navigate.mock.calls.at(-1)?.[0] as {
      search: (previous: WorkPlanningSearch) => WorkPlanningSearch
    }
    expect(switchView.search(mocks.search)).toMatchObject({
      view: 'calendar',
      date: '2026-11-13',
      period: 'month',
    })
  })

  it('updates shareable filters without dropping the selected view or period', () => {
    mocks.search = { view: 'calendar', date: '2026-11-13', period: 'week', q: 'Oficinas' }
    render()
    mocks.fields.get('Equipo')?.('unassigned')
    const navigation = mocks.navigate.mock.calls.at(-1)?.[0] as {
      search: (previous: WorkPlanningSearch) => WorkPlanningSearch
    }
    expect(navigation.search(mocks.search)).toEqual({ ...mocks.search, team: 'unassigned' })
  })

  it('keeps search visible and indicates active secondary filters', () => {
    mocks.search = {
      view: 'calendar',
      date: '2026-11-13',
      period: 'week',
      technician: 'unassigned',
      status: 'scheduled',
    }
    const html = render()
    expect(html.indexOf('aria-label="Buscar cliente o centro"')).toBeLessThan(
      html.indexOf('Filtros de planificación, 2 activos'),
    )
    expect(html).toContain('Filtros de planificación, 2 activos')
    mocks.fields.get('Buscar cliente o centro')?.('Oficinas')
    const navigation = mocks.navigate.mock.calls.at(-1)?.[0] as {
      search: (previous: WorkPlanningSearch) => WorkPlanningSearch
    }
    expect(navigation.search(mocks.search)).toEqual({ ...mocks.search, q: 'Oficinas' })
    mocks.buttons.get('Quitar filtro Estado: Planificada')?.()
    const clearStatus = mocks.navigate.mock.calls.at(-1)?.[0] as typeof navigation
    expect(clearStatus.search(mocks.search)).toEqual({ ...mocks.search, status: undefined })
  })

  it('clears planning filters without changing the date, period or view', () => {
    mocks.search = {
      view: 'calendar',
      date: '2026-11-13',
      period: 'week',
      technician: 'unassigned',
      team: 'unassigned',
      status: 'scheduled',
      q: 'Oficina',
    }
    render()
    expect(mocks.buttons.has('Limpiar filtros')).toBe(true)
    mocks.buttons.get('Limpiar filtros')?.()
    const navigation = mocks.navigate.mock.calls.at(-1)?.[0] as {
      search: (previous: WorkPlanningSearch) => WorkPlanningSearch
    }
    expect(navigation.search(mocks.search)).toEqual({
      view: 'calendar',
      date: '2026-11-13',
      period: 'week',
      technician: undefined,
      team: undefined,
      status: undefined,
      q: undefined,
    })
  })

  it('guarda, actualiza la agenda y cierra el diálogo', async () => {
    mocks.open = true
    mocks.valid = true
    render()
    expect(mocks.dialog?.isDirty).toBe(true)
    mocks.dialog?.onSubmit()
    await vi.waitFor(() => expect(mocks.setOpen).toHaveBeenCalledWith(false))
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', clientId: 'client-1', title: 'Revisión' }),
    )
    expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ['office-visits', 'tenant-1'] })
  })

  it('mantiene el diálogo abierto si falla la creación', async () => {
    mocks.open = true
    mocks.valid = true
    mocks.create.mockRejectedValue(new Error('Sin conexión'))
    render()
    mocks.dialog?.onSubmit()
    await vi.waitFor(() => expect(mocks.error).toHaveBeenCalled())
    expect(mocks.setOpen).not.toHaveBeenCalledWith(false)
  })

  it('saves the dropped local time directly without changing the assignment or duration', async () => {
    const visit: VisitSummary = {
      id: 'move',
      title: 'Cristales',
      client_name: 'TEST',
      location_name: '',
      address: '',
      timezone: 'Europe/Madrid',
      scheduled_start_at: '2026-11-13T08:00:00Z',
      scheduled_end_at: '2026-11-13T09:00:00Z',
      status: 'scheduled',
      priority: 'normal',
      assigned_user_id: 'technician-1',
      notes: '',
      updated_at: 'version',
    }
    mocks.visits = [visit]
    mocks.search = { view: 'calendar', date: '2026-11-13', period: 'week' }
    render()
    const item = mocks.events[0]
    if (!item) throw new Error('Missing event')
    expect(item.start.getHours()).toBe(9)
    expect(item.editable).toBe(true)
    const change: CalendarEventChange = {
      item,
      start: new Date(2026, 10, 14, 11),
      end: new Date(2026, 10, 14, 12, 30),
      kind: 'move',
    }
    mocks.change?.({ ...change, item: { ...item, revision: 'old-version' } })
    expect(mocks.replan).not.toHaveBeenCalled()
    expect(mocks.error).toHaveBeenCalled()
    mocks.change?.(change)
    mocks.change?.(change)
    expect(mocks.setSelected).not.toHaveBeenCalled()
    expect(mocks.replan).toHaveBeenCalledTimes(1)
    expect(mocks.replan).toHaveBeenCalledWith(
      expect.objectContaining({
        visitId: visit.id,
        expectedUpdatedAt: 'version',
        localStart: '2026-11-14T11:00',
        durationMinutes: 60,
        assignedUserId: 'technician-1',
        operationId: expect.any(String),
      }),
    )
    await vi.waitFor(() =>
      expect(mocks.success).toHaveBeenCalledWith('Trabajo reprogramado', {
        description: expect.stringContaining('11:00'),
      }),
    )
    expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ['office-visits', 'tenant-1'] })
    expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ['my-visits', 'tenant-1'] })
    expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ['vacation-coverage', 'tenant-1'] })
    mocks.role = 'user'
    render()
    const event = mocks.events[0]
    if (!event) throw new Error('Missing visit event')
    expect(event.editable).toBe(false)
    mocks.click?.(event)
    expect(mocks.setSelected).toHaveBeenCalledWith(event.id)
    expect(mocks.setReplanning).toHaveBeenLastCalledWith(null)
    expect(mocks.change).toBeUndefined()
    mocks.role = 'admin'
    mocks.visits = [{ ...visit, status: 'completed' }]
    render()
    expect(mocks.events[0]?.editable).toBe(false)
  })

  it('groups a contract and opens its individual jobs, including jobs hidden by a filter', async () => {
    const visit: VisitSummary = {
      id: 'one',
      title: 'Fregar',
      client_name: 'Cliente',
      location_name: '',
      address: '',
      timezone: 'Europe/Madrid',
      scheduled_start_at: '2026-11-13T08:00:00Z',
      scheduled_end_at: '2026-11-13T09:00:00Z',
      status: 'scheduled',
      priority: 'normal',
      notes: '',
      updated_at: 'version',
      contract_id: 'contract',
      contract_title: 'Oficina',
      assigned_user_id: 'worker-one',
    }
    mocks.visits = [
      visit,
      {
        ...visit,
        id: 'two',
        title: 'Cristales',
        assigned_user_id: 'worker-two',
        scheduled_start_at: '2026-11-13T09:00:00Z',
        scheduled_end_at: '2026-11-13T10:00:00Z',
      },
    ]
    mocks.search = {
      view: 'calendar',
      date: '2026-11-13',
      period: 'week',
      technician: 'worker-one',
    }
    render()
    // A filter hides a visit of the contract: moving the group would move work that is not visible.
    expect(mocks.calendarIds).toEqual(['contract:contract:2026-11-13'])
    expect(mocks.events.some((event) => event.editable)).toBe(false)
    expect(mocks.events[0]?.description).toContain('1 de 2 trabajos')
    const hiddenEvent = mocks.events[0]
    if (!hiddenEvent) throw new Error('Missing event')
    mocks.change?.({
      item: hiddenEvent,
      kind: 'move',
      start: new Date(2026, 10, 14, 9),
      end: new Date(2026, 10, 14, 11),
    })
    expect(mocks.replanContract).not.toHaveBeenCalled()

    mocks.search = { view: 'calendar', date: '2026-11-13', period: 'week' }
    render()
    expect(mocks.events.every((event) => event.editable)).toBe(true)
    const event = mocks.events[0]
    if (!event) throw new Error('Missing event')
    expect(event.title).toBe('Oficina')
    expect(event.resizable).toBe(false)
    mocks.change?.({
      item: event,
      kind: 'move',
      start: new Date(2026, 10, 14, 9),
      end: new Date(2026, 10, 14, 11),
    })
    await vi.waitFor(() =>
      expect(mocks.replanContract).toHaveBeenCalledWith(
        expect.objectContaining({
          contractId: 'contract',
          sourceDate: '2026-11-13',
          shiftMinutes: 1440,
          visits: [
            { id: 'one', updated_at: 'version' },
            { id: 'two', updated_at: 'version' },
          ],
        }),
      ),
    )
    mocks.click?.(event)
    expect(mocks.setSelected).toHaveBeenCalledWith(event.id)
    expect(mocks.setReplanning).toHaveBeenLastCalledWith(null)
    mocks.selectedVisitId = event.id
    const html = render()
    expect(html).toContain('Fregar')
    expect(html).toContain('Cristales')
    expect(html).toContain('Reprogramar')
    expect(html).toContain('Ver parte')
    const secondVisit = mocks.visits[1]
    if (!secondVisit) throw new Error('Missing second visit')
    mocks.visits = [visit, { ...secondVisit, status: 'completed' }]
    render()
    expect(mocks.events[0]?.editable).toBe(false)
  })

  it('restores a failed optimistic move and retries it with the same operation id', async () => {
    mocks.visits = [
      {
        id: 'visit',
        title: 'Revisión',
        client_name: 'TEST',
        location_name: '',
        address: '',
        timezone: 'Europe/Madrid',
        status: 'scheduled',
        priority: 'normal',
        notes: '',
        updated_at: 'version',
        scheduled_start_at: '2026-11-13T08:00:00Z',
        scheduled_end_at: '2026-11-13T09:00:00Z',
      },
    ]
    mocks.search = { date: '2026-11-13', period: 'day' }
    mocks.replan.mockRejectedValueOnce(new Error('Sin conexión'))
    render()
    const item = mocks.events[0]
    if (!item) throw new Error('Missing event')
    const change: CalendarEventChange = {
      item,
      kind: 'move',
      start: new Date(2026, 10, 12, 9),
      end: new Date(2026, 10, 12, 10),
    }
    mocks.change?.(change)
    await vi.waitFor(() => expect(mocks.setPending).toHaveBeenCalledTimes(2))
    const add = mocks.setPending.mock.calls[0]?.[0]
    const undo = mocks.setPending.mock.calls[1]?.[0]
    expect(add({})).toEqual({ visit: change })
    expect(undo({ visit: change })).toEqual({})
    expect(mocks.error).toHaveBeenCalledWith('No se pudo reprogramar el trabajo', {
      description: 'Sin conexión',
    })
    mocks.change?.(change)
    expect(mocks.replan).toHaveBeenCalledTimes(2)
    expect(mocks.replan.mock.calls[1]?.[0]).toEqual(mocks.replan.mock.calls[0]?.[0])
    await vi.waitFor(() => expect(mocks.success).toHaveBeenCalled())
  })
})
