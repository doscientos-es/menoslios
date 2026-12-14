import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { UserFrame } from './technician-frame'

const { session, signOut, navigate, menuItem, platformAccess } = vi.hoisted(() => ({
  session: vi.fn(),
  signOut: vi.fn(),
  navigate: vi.fn(),
  menuItem: vi.fn(),
  platformAccess: vi.fn(),
}))

vi.mock('@tanstack/react-query', () => ({ useQuery: platformAccess }))
vi.mock('@tanstack/react-router', () => ({
  Link: ({
    to,
    children,
    ...props
  }: {
    to: string
    children: ReactNode
    [key: string]: unknown
  }) => {
    const { activeProps: _activeProps, activeOptions: _activeOptions, ...domProps } = props
    return (
      <a href={to} {...domProps}>
        {children}
      </a>
    )
  },
  useNavigate: () => navigate,
}))
vi.mock('@/features/auth', () => ({
  useSession: session,
  useSignOut: () => signOut,
  UserAvatar: () => <span aria-hidden="true" />,
  roleLabels: { user: 'Usuario', admin: 'Administrador' },
}))
vi.mock('@/features/global-search', () => ({
  recentSectionScope: () => undefined,
  GlobalSearch: ({ data }: { data?: unknown }) => (
    <span>{data ? 'Datos de empresa' : 'Buscar secciones'}</span>
  ),
}))
vi.mock('@/features/superadmin', () => ({
  platformAccessQuery: (userId: string) => ({ queryKey: ['platform-access', userId] }),
}))
vi.mock('@doscientos/ui', () => {
  const box = ({ children, ...props }: { children?: ReactNode } & Record<string, unknown>) => (
    <div {...props}>{children}</div>
  )
  return {
    AppShell: box,
    AppShellContent: ({
      children,
      size,
      padded,
      scrollable,
      ...props
    }: {
      children?: ReactNode
      size?: string
      padded?: boolean
      scrollable?: boolean
      [key: string]: unknown
    }) => (
      <div data-size={size} data-padded={padded} data-scrollable={scrollable} {...props}>
        {children}
      </div>
    ),
    AppShellMain: box,
    AppShellMobileHeader: box,
    AppShellSidebar: box,
    Avatar: box,
    AvatarFallback: box,
    Button: ({
      children,
      variant: _variant,
      onPress: _onPress,
      ...props
    }: {
      children: ReactNode
      variant?: string
      onPress?: () => void
    }) => <button {...props}>{children}</button>,
    DropdownMenuContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    DropdownMenuGroup: box,
    DropdownMenuItem: menuItem,
    DropdownMenuLabel: box,
    DropdownMenuSeparator: () => <hr />,
    DropdownMenuTrigger: box,
    Toaster: () => null,
  }
})

describe('worker navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    platformAccess.mockReturnValue({ data: false })
    session.mockReturnValue({
      userId: 'worker-user',
      fullName: 'Ana Pérez',
      email: 'ana@example.test',
      role: 'user',
      tenantId: 'one',
      companies: [{ id: 'one', name: 'Empresa Uno' }],
    })
    menuItem.mockImplementation(({ children }: { children: ReactNode }) => <span>{children}</span>)
  })

  it('shows worker-only navigation on desktop and mobile without office links', () => {
    const html = renderToStaticMarkup(
      <UserFrame>
        <p>Contenido</p>
      </UserFrame>,
    )
    expect(html).toContain('Empresa Uno')
    expect(html).toContain('Ana Pérez')
    expect(html).toContain('md:flex')
    expect(html).toContain('aria-label="Navegación móvil"')
    expect(html).toContain('class="mobile-bottom-nav"')
    expect(html).toContain('Contenido')
    for (const path of ['/mi-jornada', '/mis-vacaciones', '/ajustes']) {
      expect(html).toContain(`href="${path}"`)
    }
    for (const path of ['/clientes', '/facturas', '/trabajos', '/calendario', '/superadmin']) {
      expect(html).not.toContain(`href="${path}"`)
    }
    expect(html).toContain('Menú de usuario')
    expect(html).not.toContain('Administración de Menos Líos')
    expect(html).toContain('Buscar secciones')
    expect(html).toContain('>Buscar</span>')
    expect(html).not.toContain('Datos de empresa')
  })

  it('opens platform administration from either worker menu only with platform access', () => {
    platformAccess.mockReturnValue({ data: true })
    const html = renderToStaticMarkup(<UserFrame>Contenido</UserFrame>)

    expect(platformAccess).toHaveBeenCalledWith({ queryKey: ['platform-access', 'worker-user'] })
    expect(html).toContain('Plataforma')
    const items = menuItem.mock.calls.filter(
      ([props]) => props.children === 'Administración de Menos Líos',
    )
    expect(items).toHaveLength(2)
    for (const [item] of items) item.onAction()
    expect(navigate).toHaveBeenCalledTimes(2)
    expect(navigate).toHaveBeenCalledWith({ to: '/superadmin' })
  })

  it('keeps the page in a dedicated keyboard-accessible content region', () => {
    const html = renderToStaticMarkup(<UserFrame>Final de la página</UserFrame>)

    expect(html).toContain('class="user-frame"')
    expect(html).toContain('class="user-frame__main"')
    expect(html).toContain('data-size="full"')
    expect(html).toContain('data-padded="false"')
    expect(html).toContain('data-scrollable="true"')
    expect(html).toContain('class="user-frame__content"')
    expect(html).toContain('role="region"')
    expect(html).toContain('aria-label="Contenido principal"')
    expect(html).toContain('tabindex="0"')
    expect(html).toContain('<div class="user-frame__page">Final de la página</div>')
    expect(html).toContain('workspace-topbar user-frame__topbar')
    expect(html.indexOf('workspace-topbar__heading')).toBeLessThan(
      html.indexOf('id="main-content"'),
    )
    expect(html.indexOf('workspace-topbar__tabs')).toBeLessThan(html.indexOf('id="main-content"'))
  })

  it('opens personal settings and password change, and signs out from the menu', () => {
    renderToStaticMarkup(<UserFrame>Contenido</UserFrame>)
    const action = (label: string) => {
      const item = menuItem.mock.calls.find(([props]) => props.children === label)?.[0]
      if (!item) throw new Error(`Missing menu item: ${label}`)
      item.onAction()
    }
    action('Ajustes y empresas')
    action('Cambiar contraseña')
    action('Cerrar sesión')
    expect(navigate).toHaveBeenCalledWith({ to: '/ajustes' })
    expect(navigate).toHaveBeenCalledWith({ to: '/nueva-contrasena' })
    expect(signOut).toHaveBeenCalledOnce()
  })
})
