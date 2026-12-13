import {
  AppShell,
  AppShellContent,
  AppShellMain,
  AppShellMobileHeader,
  AppShellSidebar,
  AppShellSidebarContent,
  AppShellSidebarFooter,
  AppShellSidebarHeader,
  buttonVariants,
  cn,
} from '@doscientos/ui'
import {
  ArrowLeft,
  WarningCircle,
  Buildings,
  ChartBar,
  CreditCard,
  IdentificationCard,
  ListChecks,
  Package,
  Receipt,
  ShieldCheck,
  UserPlus,
  Wallet,
} from '@phosphor-icons/react'
import { Link } from '@tanstack/react-router'
import { useEffect, useRef, type ReactNode } from 'react'

import type { AuthSession } from '@/features/auth'

import {
  companySectionSearch,
  directorySearch,
  invoiceNavigation,
  onboardingSearch,
  platformLocationKey,
  type PlatformSearch,
} from '../domain/platform-navigation'

const sections = [
  { id: 'suscripcion', label: 'Suscripción', icon: Wallet },
  { id: 'datos', label: 'Datos', icon: IdentificationCard },
  { id: 'modulos', label: 'Módulos', icon: Package },
  { id: 'pagos', label: 'Pagos', icon: CreditCard },
] as const

export function CompanyNavigation({ search }: { search: PlatformSearch }) {
  const section = search.seccion ?? 'suscripcion'
  return (
    <nav aria-label="Secciones de la empresa" className="flex gap-1">
      {sections.map(({ id, label, icon: Icon }) => (
        <Link
          key={id}
          to="/superadmin"
          search={companySectionSearch(search, id)}
          activeOptions={{ exact: true, includeSearch: true, explicitUndefined: true }}
          aria-current={id === section ? 'page' : undefined}
          className="hover:bg-muted hover:text-foreground inline-flex items-center gap-1.5"
        >
          <Icon aria-hidden="true" className="hidden size-4 shrink-0 min-[380px]:block" />
          {label}
        </Link>
      ))}
    </nav>
  )
}

function ReturnToWorkspace({ session }: { session: AuthSession | null }) {
  const company = session?.companies.find((item) => item.id === session.tenantId)
  const label = `Volver a ${company?.name ?? 'la aplicación'}`
  return (
    <Link
      to={session?.role === 'user' ? '/mi-jornada' : '/'}
      activeOptions={{ exact: true }}
      className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'min-w-0 justify-start')}
      aria-label={label}
      title={label}
    >
      <ArrowLeft aria-hidden="true" />
      <span className="truncate">{label}</span>
    </Link>
  )
}

export function PlatformShell({
  session,
  search,
  children,
}: {
  session: AuthSession | null
  search: PlatformSearch
  children: ReactNode
}) {
  const main = useRef<HTMLElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const location = platformLocationKey(search)
  const previousLocation = useRef(location)
  useEffect(() => {
    if (previousLocation.current === location) return
    previousLocation.current = location
    if (content.current) content.current.scrollTop = 0
    main.current?.focus({ preventScroll: true })
  }, [location])

  return (
    <AppShell className="h-dvh">
      <a href="#platform-content" className="skip-link">
        Saltar al contenido
      </a>
      <AppShellSidebar width="compact">
        <AppShellSidebarHeader className="px-3 py-4">
          <PlatformBrand />
        </AppShellSidebarHeader>
        <AppShellSidebarContent className="px-2" aria-label="Navegación de plataforma">
          <PlatformNavigation search={search} />
        </AppShellSidebarContent>
        <AppShellSidebarFooter className="px-2 py-2">
          <ReturnToWorkspace session={session} />
          {session?.email ? (
            <p className="text-muted-foreground truncate px-1 text-xs" title={session.email}>
              {session.email}
            </p>
          ) : null}
        </AppShellSidebarFooter>
      </AppShellSidebar>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <AppShellMobileHeader className="h-auto flex-col items-stretch gap-1 py-2">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <PlatformBrand />
            <ReturnToWorkspace session={session} />
          </div>
          <nav
            aria-label="Navegación de plataforma"
            className="-mx-3 [scrollbar-width:thin] overflow-x-auto px-3"
          >
            <PlatformNavigation search={search} mobile />
          </nav>
        </AppShellMobileHeader>
        <AppShellMain ref={main} id="platform-content" tabIndex={-1}>
          <AppShellContent ref={content} density="compact" size="full" padded={false}>
            <div className="mx-auto max-w-7xl px-3 py-4 sm:px-6 sm:py-6 lg:px-8">{children}</div>
          </AppShellContent>
        </AppShellMain>
      </div>
    </AppShell>
  )
}

function PlatformBrand() {
  return (
    <div className="flex shrink-0 items-center gap-2">
      <ShieldCheck aria-hidden="true" className="text-muted-foreground size-4" />
      <div>
        <p className="text-foreground text-sm font-semibold">Menos Líos</p>
        <p className="text-muted-foreground text-xs">Plataforma</p>
      </div>
    </div>
  )
}

const platformSections = [
  { id: 'resumen', label: 'Resumen', icon: ChartBar },
  { id: 'altas', label: 'Altas', icon: UserPlus },
  { id: undefined, label: 'Empresas', icon: Buildings },
  { id: 'facturas', label: 'Facturas', icon: Receipt },
  { id: 'planes', label: 'Planes y precios', icon: Wallet },
  { id: 'incidencias', label: 'Incidencias', icon: WarningCircle },
  { id: 'actividad', label: 'Actividad', icon: ListChecks },
] as const

function PlatformNavigation({ search, mobile }: { search: PlatformSearch; mobile?: boolean }) {
  const active = search.origen === 'altas' ? 'altas' : search.vista
  return (
    <ul className={mobile ? 'flex min-w-max gap-1' : 'space-y-1'}>
      {platformSections.map(({ id, label, icon: Icon }) => (
        <li key={label} className="min-w-0">
          <Link
            to="/superadmin"
            search={
              id === 'facturas'
                ? invoiceNavigation(search)
                : id === 'altas'
                  ? active === 'altas'
                    ? onboardingSearch(search.q, search.alta, search.page)
                    : onboardingSearch()
                  : id
                    ? { vista: id }
                    : directorySearch(search)
            }
            activeOptions={{ exact: true, includeSearch: true, explicitUndefined: true }}
            aria-current={
              active === id
                ? search.empresa || search.plan || search.referencia
                  ? 'location'
                  : 'page'
                : undefined
            }
            className={cn(
              buttonVariants({ variant: active === id ? 'secondary' : 'ghost', size: 'sm' }),
              'w-full',
              mobile ? 'min-h-10 px-3' : 'justify-start',
            )}
          >
            <Icon aria-hidden="true" className={mobile ? 'hidden min-[380px]:block' : undefined} />
            <span>{label}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
