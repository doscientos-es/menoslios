import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import type { SaveStatus } from '@/shared/store/store'

const state = vi.hoisted(() => ({
  pathname: '/',
  saveStatus: { state: 'saved' } as SaveStatus,
  canManageVacations: true,
  canReadInvoices: true,
  canEditSettings: true,
  canReadWork: true,
  canReadClients: true,
  showAccountMenu: false,
  companies: [] as Array<{ id: string; name: string; role: 'admin' }>,
  canPermission(permission: string) {
    if (permission === 'clients:read') return this.canReadClients
    return permission === 'vacations:manage'
      ? this.canManageVacations
      : permission === 'invoices:read'
        ? this.canReadInvoices
        : permission === 'settings:write'
          ? this.canEditSettings
          : permission === 'work:read' || permission === 'calendar:global'
            ? this.canReadWork
            : true
  },
}))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useNavigate: () => vi.fn(),
  useRouterState: () => state.pathname,
}))
vi.mock('@doscientos/ui', async (importOriginal) => ({
  ...(await importOriginal()),
  DropdownMenuContent: ({
    children,
    'aria-label': ariaLabel,
  }: {
    children: ReactNode
    'aria-label'?: string
  }) =>
    state.showAccountMenu ? (
      <div role="menu" aria-label={ariaLabel}>
        {children}
      </div>
    ) : null,
  DropdownMenuGroup: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({ children, textValue }: { children: ReactNode; textValue?: string }) => (
    <div role="menuitem" aria-label={textValue}>
      {children}
    </div>
  ),
  DropdownMenuLabel: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DropdownMenuSeparator: () => <hr />,
  DropdownMenuTrigger: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal()),
  useQuery: () => ({ data: false }),
}))
vi.mock('@/features/ai', () => ({
  AiChatProvider: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@/features/auth', () => ({
  can: (_role: string, permission: string) => state.canPermission(permission),
  CompanyDialog: () => null,
  UserAvatar: () => null,
  roleLabels: { admin: 'Administrador' },
  useCompanyActions: () => ({ switchTo: vi.fn() }),
  useSession: () => ({
    role: 'admin',
    fullName: 'Ana',
    email: 'ana@example.com',
    tenantId: 'company',
    userId: 'user',
    companies: state.companies,
  }),
  useSignOut: () => vi.fn(),
}))
vi.mock('@/features/auth/domain/permissions', () => ({
  can: (_role: string, permission: string) => state.canPermission(permission),
}))
vi.mock('@/features/billing', () => ({ PlanBanner: () => null }))
vi.mock('@/features/global-search', async () => ({
  workspaceSearchActions: (
    await import('../features/global-search/application/workspace-search-actions')
  ).workspaceSearchActions,
  GlobalSearch: () => <span>Búsqueda global</span>,
  recentSectionScope: () => undefined,
}))
vi.mock('@/features/invoices', () => ({
  ContractInvoiceNotifications: () => <span>Avisos de facturas</span>,
}))
vi.mock('@/features/product-modules', () => ({
  useModuleEnabled: () => false,
  useStaffModule: () => true,
}))
vi.mock('@/features/superadmin', () => ({ platformAccessQuery: () => ({}) }))
vi.mock('@/features/vacations', () => ({ PendingAbsenceNotifications: () => <span>Avisos</span> }))
vi.mock('@/shared/store/store', () => ({
  retryStoreSaves: vi.fn(),
  useSaveStatus: () => state.saveStatus,
  useTenantData: () => ({ tenant: { id: 'company', name: 'Empresa' } }),
}))

import { AppFrame } from './app-frame'

describe('estado de guardado en la aplicación', () => {
  it('shows a structured account panel with the active company and account actions', () => {
    state.showAccountMenu = true
    state.companies = [
      { id: 'company', name: 'Empresa', role: 'admin' },
      { id: 'other', name: 'Otra empresa', role: 'admin' },
    ]
    try {
      const html = renderToStaticMarkup(<AppFrame>Contenido</AppFrame>)
      const panel = html.slice(html.indexOf('aria-label="Menú de cuenta"'))

      expect(panel).toContain('Ana')
      expect(panel).toContain('ana@example.com')
      expect(panel).toContain('Empresas')
      expect(panel).toContain('Empresa')
      expect(panel).toContain('Activa')
      expect(panel).toContain('Otra empresa')
      expect(panel).toContain('Nueva empresa')
      expect(panel).toContain('Personalizar Menos Líos')
      expect(panel).toContain('Ajustes')
      expect(panel).toContain('Cambiar contraseña')
      expect(panel).toContain('Cerrar sesión')
    } finally {
      state.showAccountMenu = false
      state.companies = []
    }
  })

  it('shows the company and section trail only on internal pages', () => {
    try {
      for (const pathname of [
        '/',
        '/presupuestos',
        '/presupuestos/',
        '/clientes',
        '/ajustes',
        '/proyectos',
        '/proyectos/123',
        '/proyectos/123/',
      ]) {
        state.pathname = pathname
        const html = renderToStaticMarkup(<AppFrame>Contenido</AppFrame>)
        const topbar = html.slice(
          html.indexOf('workspace-topbar__identity'),
          html.indexOf('Búsqueda global'),
        )
        expect(topbar).not.toContain('Empresa')
        expect(topbar).toContain('workspace-topbar__heading')
      }

      for (const pathname of ['/presupuestos/123', '/clientes/123/editar']) {
        state.pathname = pathname
        const html = renderToStaticMarkup(<AppFrame>Contenido</AppFrame>)
        const topbar = html.slice(
          html.indexOf('workspace-topbar__identity'),
          html.indexOf('Búsqueda global'),
        )
        expect(topbar).toContain('Empresa')
        expect(topbar).toContain('Ventas')
      }
    } finally {
      state.pathname = '/'
    }
  })

  it('expands workers and vacation management to the available width', () => {
    state.pathname = '/vacaciones'
    const wide = renderToStaticMarkup(<AppFrame>Vacaciones</AppFrame>)
    expect(wide).toContain('data-size="full"')
    expect(wide).toContain('max-w-none')
    expect(wide).toContain('workspace-topbar--full')
    expect(wide).not.toContain('workspace-content')
    state.pathname = '/trabajadores'
    expect(renderToStaticMarkup(<AppFrame>Trabajadores</AppFrame>)).toContain('data-size="full"')
    state.pathname = '/'
    const standard = renderToStaticMarkup(<AppFrame>Resumen</AppFrame>)
    expect(standard).toContain('data-size="wide"')
    expect(standard).toContain('workspace-content')
    expect(standard).not.toContain('workspace-topbar--full')
  })
  it('scopes the compact office layout to the admin shell', () => {
    const html = renderToStaticMarkup(<AppFrame>Contenido</AppFrame>)
    expect(html).toContain('admin-frame')
    expect(html).toContain('md:px-6')
    expect(html).toContain('md:py-6')
  })
  it('places the global calendar just below Mi jornada in General', () => {
    const html = renderToStaticMarkup(<AppFrame>Contenido de la página</AppFrame>)
    expect(html).toContain('href="/calendario"')
    expect(html).not.toContain('href="/trabajos"')
    expect(html).not.toContain('href="/agenda"')
    expect(html).not.toContain('>Agenda<')
    expect(html).toContain('href="/trabajadores"')
    const general = html.slice(html.indexOf('>General<'), html.indexOf('>Ventas<'))
    const sales = html.slice(html.indexOf('>Ventas<'), html.indexOf('>Operaciones<'))
    const operations = html.slice(html.indexOf('>Operaciones<'), html.indexOf('>Finanzas<'))
    expect(sales).toContain('href="/contratos"')
    expect(general).toContain('href="/horarios"')
    expect(general.indexOf('href="/mi-jornada"')).toBeLessThan(
      general.indexOf('href="/calendario"'),
    )
    expect(general.indexOf('href="/calendario"')).toBeLessThan(general.indexOf('href="/horarios"'))
    expect(operations).not.toContain('href="/calendario"')
    expect(operations).not.toContain('href="/horarios"')
    expect(html).not.toContain('href="/vacaciones"')
  })

  it('offers the main modules in a mobile bar and honors work permissions', () => {
    const html = renderToStaticMarkup(<AppFrame>Contenido</AppFrame>)
    const mobile = html.slice(html.indexOf('aria-label="Navegación móvil"'))
    expect(mobile).toContain('class="mobile-bottom-nav"')
    for (const path of ['/presupuestos', '/clientes', '/calendario']) {
      expect(mobile).toContain(`href="${path}"`)
    }
    expect(mobile).toContain('>Buscar</span>')
    expect(mobile.match(/<a /g)).toHaveLength(4)
    state.canReadWork = false
    try {
      const restricted = renderToStaticMarkup(<AppFrame>Contenido</AppFrame>)
      expect(restricted).not.toContain('href="/calendario"')
    } finally {
      state.canReadWork = true
    }
  })

  it('applies stored mobile shortcuts and desktop order without reviving restricted links', () => {
    const getItem = vi.fn((key: string) =>
      key === 'menoslios:interface:v1:company:user'
        ? JSON.stringify({
            mobile: ['/facturas', '/trabajos', '/clientes', '/personalizar'],
            desktopGroups: ['finance', 'sales'],
            desktopItems: ['/contabilidad', '/facturas'],
          })
        : null,
    )
    vi.stubGlobal('window', { localStorage: { getItem } })
    state.canReadWork = false
    try {
      const html = renderToStaticMarkup(<AppFrame>Contenido</AppFrame>)
      const desktop = html.slice(html.indexOf('<nav'), html.indexOf('</nav>'))
      const mobile = html.slice(html.indexOf('aria-label="Navegación móvil"'))

      expect(getItem).toHaveBeenCalledWith('menoslios:interface:v1:company:user')
      expect(desktop.indexOf('>Finanzas<')).toBeLessThan(desktop.indexOf('>Ventas<'))
      expect(desktop.indexOf('>Contabilidad</a>')).toBeLessThan(desktop.indexOf('>Facturas</a>'))
      expect([...mobile.matchAll(/href="([^"]+)"/g)].map((match) => match[1])).toEqual([
        '/facturas',
        '/clientes',
        '/personalizar',
        '/',
      ])
    } finally {
      state.canReadWork = true
      vi.unstubAllGlobals()
    }
  })

  it('puts hidden permitted desktop links in a collapsed Otros section, without changing mobile shortcuts', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () =>
          JSON.stringify({
            desktopHidden: ['/facturas', '/clientes', '/trabajos'],
            mobile: ['/clientes'],
          }),
      },
    })
    state.canReadWork = false
    try {
      const html = renderToStaticMarkup(<AppFrame>Contenido</AppFrame>)
      const desktop = html.slice(html.indexOf('<nav'), html.indexOf('</nav>'))
      const others = desktop.slice(desktop.indexOf('<details'))
      expect(others).toMatch(/^<details(?=[^>]*>)(?![^>]* open)[^>]*><summary/)
      expect(others).toContain('Otros')
      expect(others).toContain('href="/facturas"')
      expect(others).not.toContain('href="/clientes"')
      expect(desktop.slice(0, desktop.indexOf('<details'))).toContain('>Clientes</a>')
      expect(desktop.match(/href="\/clientes"/g)).toHaveLength(1)
      expect(desktop).not.toContain('href="/calendario"')
      const mobile = html.slice(html.indexOf('aria-label="Navegación móvil"'))
      expect(mobile).toContain('href="/clientes"')
    } finally {
      state.canReadWork = true
      vi.unstubAllGlobals()
    }
  })

  it('omits Clientes when the account cannot open the directory', () => {
    state.canReadClients = false
    try {
      expect(renderToStaticMarkup(<AppFrame>Contenido</AppFrame>)).not.toContain('href="/clientes"')
    } finally {
      state.canReadClients = true
    }
  })

  it('places settings in the sidebar footer instead of the main navigation', () => {
    const html = renderToStaticMarkup(<AppFrame>Contenido</AppFrame>)
    const sidebarNav = html.slice(html.indexOf('<nav'), html.indexOf('</nav>'))
    const footer = html.slice(html.indexOf('</nav>'), html.indexOf('data-slot="app-shell-main"'))
    expect(sidebarNav).not.toContain('href="/ajustes"')
    expect(footer).toContain('aria-label="Ajustes"')
    expect(footer).toContain('Avisos')
    expect(footer.indexOf('>Guardado</span>')).toBeLessThan(footer.indexOf('aria-label="Ajustes"'))
  })

  it('hides the footer actions when the user lacks their permissions', () => {
    state.canManageVacations = false
    state.canReadInvoices = false
    state.canEditSettings = false
    try {
      const html = renderToStaticMarkup(<AppFrame>Contenido</AppFrame>)
      expect(html).not.toContain('aria-label="Ajustes"')
      expect(html).not.toContain('Avisos')
    } finally {
      state.canManageVacations = true
      state.canReadInvoices = true
      state.canEditSettings = true
    }
  })

  it('mantiene Guardado en la barra lateral, pero solo muestra el progreso en la cabecera móvil', () => {
    const render = () => renderToStaticMarkup(<AppFrame>Contenido de la página</AppFrame>)
    const header = (html: string) => html.slice(html.indexOf('<header'), html.indexOf('</header>'))
    const idle = render()
    expect(idle.slice(0, idle.indexOf('<header'))).toContain('>Guardado</span>')
    expect(header(idle)).not.toContain('>Guardado</span>')
    state.saveStatus = { state: 'saving' }
    try {
      expect(header(render())).toContain('>Guardando…</span>')
    } finally {
      state.saveStatus = { state: 'saved' }
    }
  })
})
