import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkersSearch } from '../domain/worker-navigation'
import { WorkersPage } from './workers-page'

const mocks = vi.hoisted(() => ({
  search: {} as WorkersSearch,
  navigate: vi.fn(),
  schedule: vi.fn(),
  vacations: vi.fn(),
  directory: vi.fn(),
  teams: vi.fn(),
  data: vi.fn(),
  calendar: vi.fn(),
  role: 'admin' as 'admin' | 'user',
  documents: vi.fn(),
}))
vi.mock('@tanstack/react-router', () => ({
  useSearch: () => mocks.search,
  useNavigate: () => mocks.navigate,
  Link: ({
    children,
    to,
    search,
    ...props
  }: {
    children: ReactNode
    to: string
    search?: WorkersSearch
  }) => (
    <a {...props} href={`${to}${search ? `?${new URLSearchParams(search).toString()}` : ''}`}>
      {children}
    </a>
  ),
}))
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}))
vi.mock('@/features/auth', () => ({
  useSession: () => ({ tenantId: 'company', role: mocks.role, userId: 'admin' }),
  can: (role: string) => role === 'admin',
}))
vi.mock('./team-calendar', () => ({ TeamCalendar: mocks.calendar }))
vi.mock('./worker-documents', () => ({ WorkerDocuments: mocks.documents }))
vi.mock('../application/use-workers-data', () => ({ useWorkersData: mocks.data }))
vi.mock('@/features/settings/ui/team-section', () => ({ TeamSection: mocks.directory }))
vi.mock('@/features/staff-schedules', () => ({
  StaffSchedulesPage: mocks.schedule,
  StaffFunctionsSection: () => <p>Funciones</p>,
}))
vi.mock('./worker-vacations', () => ({ WorkerVacations: mocks.vacations }))
vi.mock('@/features/work-teams', () => ({
  WorkTeamForm: () => null,
  WorkTeamsSection: mocks.teams,
  workTeamsQuery: () => ({ queryKey: ['work-teams'] }),
}))

describe('workers module navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.search = {}
    mocks.role = 'admin'
    mocks.data.mockReturnValue({
      pending: false,
      failed: false,
      people: [
        { userId: 'ana', fullName: 'Ana', email: 'ana@example.com', role: 'user' },
        { userId: 'bea', fullName: 'Bea', email: 'bea@example.com', role: 'user' },
      ],
      teams: [
        { id: 'north', name: 'Equipo Norte', description: '', memberIds: ['ana'], archived: false },
      ],
    })
    for (const component of [
      mocks.directory,
      mocks.calendar,
      mocks.schedule,
      mocks.vacations,
      mocks.teams,
      mocks.documents,
    ])
      component.mockReturnValue(null)
  })

  it('provides one top-level calendar for team planning', () => {
    const html = renderToStaticMarkup(<WorkersPage />)
    expect(html).toMatch(/<h1[^>]*>Trabajadores<\/h1>/)
    expect(html).not.toContain('Invitar personas')
    expect(html).toMatch(/aria-current="page"[^>]*>Personas<\/a>/)
    expect(html).not.toContain('Las personas de tu empresa, sus equipos y su disponibilidad')
    expect(html).not.toContain('Equipos activos')
    expect(html).not.toContain('Sin equipo')
    expect(html).not.toContain('<strong')
    for (const view of ['equipos', 'calendario', 'funciones'])
      expect(html).toContain(`vista=${view}`)
    expect(html).toContain('Calendario del equipo')
    expect(html).not.toContain('vista=horarios')
    expect(html).not.toContain('vista=vacaciones')
    expect(html).not.toContain('Organigrama')
    expect(html).not.toContain('vista=organigrama')
    expect(mocks.directory.mock.calls[0]?.[0].memberIds).toBeUndefined()
    expect(mocks.directory.mock.calls[0]?.[0].showInviteLink).toBe(true)
  })

  it('shows the team directory instead of the people directory on the Equipos tab', () => {
    mocks.search = { vista: 'equipos' }
    const html = renderToStaticMarkup(<WorkersPage />)
    expect(html).toMatch(/aria-current="page"[^>]*>Equipos<\/a>/)
    expect(mocks.teams).toHaveBeenCalledOnce()
    expect(mocks.teams.mock.calls[0]?.[0]).toMatchObject({
      tenantId: 'company',
      people: [
        { id: 'ana', label: 'Ana' },
        { id: 'bea', label: 'Bea' },
      ],
    })
    expect(mocks.directory).not.toHaveBeenCalled()
  })

  it.each(['horarios', 'vacaciones'] as const)(
    'keeps team and date context when returning from %s',
    (vista) => {
      mocks.search = { vista, equipo: 'north', fecha: '2026-11-27' }
      const html = renderToStaticMarkup(<WorkersPage />)
      const child = vista === 'horarios' ? mocks.schedule : mocks.vacations
      expect(child.mock.calls[0]?.[0].memberIds).toEqual(['ana'])
      expect(html).toContain('Equipo Norte')
      expect(html).toContain('Editar equipo')
      expect(html).toContain('equipo=north')
      expect(html).toContain('aria-current="location"')
      expect(html).toContain('Volver al calendario del equipo')
      expect(html).toContain(
        'href="/trabajadores?vista=calendario&amp;equipo=north&amp;fecha=2026-11-27"',
      )
      if (vista === 'horarios') expect(child.mock.calls[0]?.[0].initialDate).toBe('2026-11-27')
      expect(html).toContain('href="/trabajadores?vista=equipos"')
      expect(html).not.toContain('vista=organigrama')
    },
  )

  it('selects the URL vacation view and changes it without dropping date or scope', () => {
    mocks.search = {
      vista: 'vacaciones',
      persona: 'ana',
      fecha: '2026-11-27',
      ausencias: 'calendario',
    }
    renderToStaticMarkup(<WorkersPage />)
    const control = mocks.vacations.mock.lastCall?.[0].tabControl
    expect(control.tab).toBe('calendar')
    control.onChange('pending')
    expect(mocks.navigate).toHaveBeenLastCalledWith({
      search: {
        vista: 'vacaciones',
        persona: 'ana',
        fecha: '2026-11-27',
        ausencias: 'solicitudes',
      },
    })
  })

  it('opens the same calendar for general, team and worker scopes', () => {
    for (const [scope, members] of [
      [{}, undefined],
      [{ equipo: 'north' }, ['ana']],
      [{ persona: 'bea' }, ['bea']],
    ] as const) {
      mocks.calendar.mockClear()
      mocks.search = { ...scope, vista: 'calendario', fecha: '2026-11-27' }
      const html = renderToStaticMarkup(<WorkersPage />)
      expect(html).toMatch(/aria-current="page"[^>]*>Calendario del equipo<\/a>/)
      expect(mocks.calendar.mock.calls[0]?.[0]).toMatchObject({
        tenantId: 'company',
        memberIds: members,
      })
    }
  })

  it('does not query the calendar without management permission or for a stale scoped URL', () => {
    mocks.search = { vista: 'calendario' }
    mocks.role = 'user'
    expect(renderToStaticMarkup(<WorkersPage />)).not.toContain('vista=calendario')
    mocks.role = 'admin'
    mocks.search = { vista: 'calendario', equipo: 'missing' }
    expect(renderToStaticMarkup(<WorkersPage />)).toContain('No se encontró esta ficha')
    expect(mocks.calendar).not.toHaveBeenCalled()
  })

  it('opens individual schedules and links back to their real teams', () => {
    mocks.search = { vista: 'horarios', persona: 'ana' }
    const html = renderToStaticMarkup(<WorkersPage />)
    expect(mocks.schedule.mock.calls[0]?.[0].memberIds).toEqual(['ana'])
    expect(html).toContain('equipo=north')
    expect(html).toContain('ana@example.com')
  })

  it('opens the person profile without offering a new invitation there', () => {
    mocks.search = { persona: 'ana' }
    const html = renderToStaticMarkup(<WorkersPage />)
    expect(mocks.directory.mock.calls[0]?.[0]).toMatchObject({
      personId: 'ana',
      memberIds: ['ana'],
      showInviteLink: false,
    })
    expect(html).toContain('vista=calendario')
    expect(html).not.toContain('vista=horarios')
    expect(html).not.toContain('vista=vacaciones')
    expect(html).toContain('vista=documentos')
    expect(html).not.toContain('Invitar personas')
    expect(mocks.documents).not.toHaveBeenCalled()
  })

  it('opens documents in a separate person tab', () => {
    mocks.search = { persona: 'ana', vista: 'documentos' }
    const html = renderToStaticMarkup(<WorkersPage />)
    expect(html).toMatch(/aria-current="page"[^>]*>Documentos<\/a>/)
    expect(mocks.directory).not.toHaveBeenCalled()
    expect(mocks.documents.mock.calls[0]?.[0]).toMatchObject({
      tenantId: 'company',
      workerId: 'ana',
    })
  })

  it('does not expose documents to non-administrators or on another view', () => {
    mocks.search = { persona: 'ana', vista: 'documentos' }
    mocks.role = 'user'
    expect(renderToStaticMarkup(<WorkersPage />)).not.toContain('vista=documentos')
    expect(mocks.documents).not.toHaveBeenCalled()
    mocks.role = 'admin'
    mocks.search = { persona: 'ana', vista: 'horarios' }
    renderToStaticMarkup(<WorkersPage />)
    expect(mocks.documents).not.toHaveBeenCalled()
    mocks.search = { equipo: 'north', vista: 'documentos' }
    expect(renderToStaticMarkup(<WorkersPage />)).not.toContain('vista=documentos')
    expect(mocks.documents).not.toHaveBeenCalled()
  })

  it.each(['', 'Personal de la zona norte'])(
    'preserves only user-defined team descriptions: %s',
    (description) => {
      mocks.search = { equipo: 'north' }
      mocks.data.mockReturnValue({
        ...mocks.data(),
        teams: [
          { id: 'north', name: 'Equipo Norte', description, memberIds: ['ana'], archived: false },
        ],
      })
      const html = renderToStaticMarkup(<WorkersPage />)
      expect(html).not.toContain('Personas, horarios y ausencias de este equipo.')
      if (description) expect(html).toContain(description)
      else expect(html).not.toContain('<p')
    },
  )

  it('shows not-found for a stale team without exposing the whole directory', () => {
    mocks.search = { equipo: 'deleted' }
    const html = renderToStaticMarkup(<WorkersPage />)
    expect(html).toContain('No se encontró esta ficha')
    expect(mocks.directory).not.toHaveBeenCalled()
    expect(mocks.schedule).not.toHaveBeenCalled()
  })

  it('shows loading and retry states without rendering incomplete data', () => {
    mocks.data.mockReturnValue({ pending: true, people: [], teams: [] })
    expect(renderToStaticMarkup(<WorkersPage />)).toContain('Cargando trabajadores')
    mocks.data.mockReturnValue({ failed: true, people: [], teams: [] })
    expect(renderToStaticMarkup(<WorkersPage />)).toContain('Reintentar')
    expect(mocks.directory).not.toHaveBeenCalled()
  })
})
