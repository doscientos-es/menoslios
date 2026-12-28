import {
  Button,
  IconButton,
  DropdownMenuTrigger,
  AppShell,
  AppShellContent,
  AppShellMain,
  AppShellMobileHeader,
  AppShellSidebar,
  toast,
} from '@doscientos/ui'
import { Megaphone } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

import { AiChatProvider, type ClientProgress } from '@/features/ai'
import {
  can,
  CompanyDialog,
  roleLabels,
  useCompanyActions,
  useSession,
  useSignOut,
  UserAvatar,
} from '@/features/auth'
import { PlanBanner } from '@/features/billing'
import { ClientFormDialog } from '@/features/clients'
import {
  GlobalSearch,
  workspaceSearchActions,
  recentSectionScope,
  type SearchItem,
  type SearchMode,
  type SearchTarget,
} from '@/features/global-search'
import { NavigationLayoutContext, useNavigationLayout } from '@/features/interface-preferences'
import { ContractInvoiceNotifications } from '@/features/invoices'
import { useModuleEnabled, useStaffModule } from '@/features/product-modules'
import { productUpdates, useProductUpdatesRead } from '@/features/product-updates'
import { platformAccessQuery } from '@/features/superadmin'
import { PendingAbsenceNotifications } from '@/features/vacations'
import { brand } from '@/shared/lib/brand'
import { retryStoreSaves, useSaveStatus, useTenantData } from '@/shared/store/store'
import { applyDocumentBrandTheme } from '@/shared/ui/brand-theme'
import { WorkspaceChromeContext } from '@/shared/ui/workspace-page-chrome'

import { AccountMenu } from './account-menu'
import {
  FavoriteSidebarLinks,
  MobileBrandLink,
  OtherSidebarLinks,
  SidebarLink,
  type NavItem,
} from './frame-navigation'
import { MobileNavigation } from './mobile-navigation'
import { navIcons } from './nav-icons'
import { mobileDefaults, resolveNavigation, type NavigationItem } from './navigation-model'
import { MobileSaveStatus, SaveStatusIndicator, SaveStatusNotice } from './save-status-notice'

const toNavItem = (item: NavigationItem): NavItem => ({ ...item, icon: navIcons[item.icon] })

export function AppFrame({ children }: { children: ReactNode }) {
  const data = useTenantData()
  const session = useSession()
  const { tenant } = data
  const { unread } = useProductUpdatesRead(productUpdates, 'menoslios', session?.userId ?? null)
  const activeBrandColor = session?.tenantId === tenant.id ? tenant.brandColor : undefined
  useLayoutEffect(
    () => applyDocumentBrandTheme(document.documentElement.style, activeBrandColor),
    [activeBrandColor],
  )
  const procurement = useModuleEnabled(tenant.id, 'procurement')
  const staff = useStaffModule(tenant.id)
  const saveStatus = useSaveStatus()
  const { data: hasPlatformAccess } = useQuery(platformAccessQuery(session?.userId ?? ''))
  const signOut = useSignOut()
  const navigate = useNavigate()
  const { switchTo } = useCompanyActions()
  const [creatingCompany, setCreatingCompany] = useState(false)
  const proposalScope = `${tenant.id}:${session?.userId ?? ''}`
  const [clientProposal, setClientProposal] = useState<
    (ClientProgress & { live: boolean; scope: string }) | null
  >(null)
  const dismissedProposals = useRef(new Set<string>())
  const [completedClientProposal, setCompletedClientProposal] = useState<{
    id: string
    clientId: string
    scope: string
  } | null>(null)
  useEffect(() => {
    dismissedProposals.current.clear()
    setClientProposal((current) => (current?.scope === proposalScope ? current : null))
  }, [proposalScope])
  const activeProposal = clientProposal?.scope === proposalScope ? clientProposal : null
  const [searchMode, setSearchMode] = useState<SearchMode>(null)
  const [headingTarget, setHeadingTarget] = useState<HTMLDivElement | null>(null)
  const [tabsTarget, setTabsTarget] = useState<HTMLDivElement | null>(null)
  const userName = session?.fullName || session?.email || tenant.name
  const navigation = resolveNavigation({
    role: session?.role,
    hasPlatformAccess: hasPlatformAccess === true,
    hasProcurementModule: procurement,
    hasStaffModule: staff,
  })
  const groups = navigation.groups.map((group) => ({
    ...group,
    items: group.items.map(toNavItem),
  }))
  const choices = navigation.choices.map(toNavItem)
  const canSeeSettings = navigation.canSeeSettings
  const navigationLayout = useNavigationLayout({
    tenantId: tenant.id,
    userId: session?.userId ?? '',
    groups,
    choices,
    mobileDefaults,
  })
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const segments = pathname.split('/').filter(Boolean)
  const fullWidth = pathname === '/vacaciones' || pathname === '/trabajadores'
  const isInternalPage = segments.length > 1
  const hasProjectBreadcrumb = segments.length === 2 && segments[0] === 'proyectos'
  const shortcuts: Record<string, string> = {
    '/': 'g r',
    '/presupuestos': 'g p',
    '/clientes': 'g c',
    '/calendario': 'g t',
    '/trabajadores': 'g e',
    '/facturas': 'g f',
  }
  const searchNavigation: SearchItem[] = groups.flatMap((group) =>
    group.items.map((item) => ({
      id: `page:${item.to}`,
      title: item.label,
      category: 'Navegación',
      keywords: group.label,
      target: { to: item.to } as SearchTarget,
      ...(shortcuts[item.to] ? { shortcut: shortcuts[item.to] } : {}),
    })),
  )
  if (canSeeSettings)
    searchNavigation.push({
      id: 'page:settings',
      title: 'Ajustes',
      category: 'Navegación',
      target: { to: '/ajustes' },
    })
  if (session?.tenantId === tenant.id) {
    searchNavigation.unshift(
      ...workspaceSearchActions({
        canCreateClient: can(session.role, 'clients:write'),
        canCreateEstimate: can(session.role, 'estimates:write'),
        canCreateLedgerEntry: session.role === 'admin',
      }),
    )
  }
  const section =
    groups.find((group) =>
      group.items.some((item) =>
        item.to === '/' ? pathname === '/' : pathname.startsWith(item.to),
      ),
    )?.label ?? 'Mi espacio'

  /** Same menu in the sidebar footer (desktop) and the mobile header. */
  const userMenu = (placement: 'top start' | 'bottom end') => (
    <AccountMenu
      placement={placement}
      session={session}
      userName={userName}
      canSeeSettings={canSeeSettings}
      hasPlatformAccess={hasPlatformAccess === true}
      onSwitchCompany={(companyId) => {
        void switchTo(companyId).catch(() => toast.error('No se pudo cambiar de empresa.'))
      }}
      onCreateCompany={() => setCreatingCompany(true)}
      onOpenPlatform={() => void navigate({ to: '/superadmin', search: { vista: 'resumen' } })}
      onNavigate={(to) => void navigate({ to })}
      onSignOut={() => void signOut()}
    />
  )

  return (
    <AiChatProvider
      key={`${tenant.id}:${session?.userId ?? ''}`}
      tenantId={tenant.id}
      userId={session?.userId ?? ''}
      blockingDialogOpen={creatingCompany || activeProposal !== null || searchMode !== null}
      completedClientProposal={
        completedClientProposal?.scope === proposalScope ? completedClientProposal : null
      }
      onCreateClient={(proposal, proposalId) => {
        if (can(session?.role, 'clients:write'))
          setClientProposal({
            id: proposalId,
            values: proposal,
            streaming: false,
            stop: () => {},
            live: false,
            scope: proposalScope,
          })
      }}
    >
      <WorkspaceChromeContext.Provider value={{ heading: headingTarget, tabs: tabsTarget }}>
        <AppShell className="admin-frame flex h-svh flex-col overflow-hidden md:flex-row">
          <a href="#main-content" className="skip-link">
            Saltar al contenido
          </a>
          <AppShellSidebar className="workspace-sidebar hidden h-full w-56 shrink-0 flex-col md:flex">
            <div className="shrink-0 px-2 py-2">
              <Link
                to="/"
                aria-label="Ir al resumen"
                className="hover:bg-muted/70 flex min-w-0 items-center gap-3 rounded-xl px-2 py-2 transition-colors"
              >
                <span className="bg-card border-border flex h-10 w-12 shrink-0 items-center justify-center">
                  {tenant.logoUrl ? (
                    <img
                      src={tenant.logoUrl}
                      alt={tenant.name}
                      className="max-h-8 max-w-12 object-contain"
                    />
                  ) : (
                    <img src={brand.mark} alt={brand.name} className="h-5 w-auto" />
                  )}
                </span>
                <span className="min-w-0 leading-tight">
                  <span className="block truncate text-sm font-semibold tracking-tight">
                    {tenant.name}
                  </span>
                  <span className="text-muted-foreground block truncate text-xs">{brand.name}</span>
                </span>
              </Link>
            </div>

            <nav
              aria-label="Principal"
              className="min-h-0 flex-1 space-y-3 overflow-y-auto px-2 py-1"
            >
              <FavoriteSidebarLinks items={navigationLayout.desktopFavorites} />
              {navigationLayout.desktopVisible.map((group) => (
                <div key={group.id} className="space-y-1">
                  <p className="text-muted-foreground px-3 pt-1 pb-1 text-xs font-medium">
                    {group.label}
                  </p>
                  {group.items.map((item) => (
                    <SidebarLink key={item.to} {...item} />
                  ))}
                </div>
              ))}
              <OtherSidebarLinks
                key={`${tenant.id}:${session?.userId ?? ''}`}
                items={navigationLayout.desktopHidden}
              />
            </nav>

            <PlanBanner placement="sidebar" />

            <div className="border-border mt-auto shrink-0 border-t p-3">
              <div className="flex items-center gap-1 pb-2">
                <SaveStatusIndicator status={saveStatus} />
                <div className="ml-auto flex items-center gap-1">
                  {can(session?.role, 'invoices:read') && session?.tenantId ? (
                    <ContractInvoiceNotifications
                      tenantId={session.tenantId}
                      userId={session.userId}
                    />
                  ) : null}
                  {staff && can(session?.role, 'vacations:manage') && session?.tenantId ? (
                    <PendingAbsenceNotifications tenantId={session.tenantId} />
                  ) : null}
                  {canSeeSettings ? (
                    <IconButton
                      label="Ajustes"
                      variant="ghost"
                      onPress={() => void navigate({ to: '/ajustes' })}
                      className={pathname === '/ajustes' ? 'text-primary' : 'text-muted-foreground'}
                    >
                      {navIcons.settings}
                    </IconButton>
                  ) : null}
                </div>
              </div>
              {canSeeSettings ? (
                <Link
                  to="/ajustes"
                  search={{ tab: 'novedades' }}
                  className="text-muted-foreground hover:bg-muted flex items-center gap-2 rounded-md px-3 py-2 text-sm"
                >
                  <Megaphone className="size-4" aria-hidden="true" />
                  Novedades{unread > 0 ? ` (${unread})` : ''}
                </Link>
              ) : null}
              <DropdownMenuTrigger>
                <Button
                  variant="ghost"
                  aria-label="Menú de usuario"
                  className="h-auto w-full justify-start gap-3 px-3 py-2"
                >
                  <UserAvatar name={userName} avatarUrl={session?.avatarUrl} />
                  <span className="min-w-0 text-left leading-tight">
                    <span className="block truncate text-sm font-medium">{userName}</span>
                    <span className="text-muted-foreground block truncate text-xs font-normal">
                      {session?.role ? roleLabels[session.role] : ''}
                    </span>
                  </span>
                </Button>
                {userMenu('top start')}
              </DropdownMenuTrigger>
            </div>
          </AppShellSidebar>

          <AppShellMobileHeader className="workspace-mobile-header hidden max-md:flex">
            <MobileBrandLink
              to="/"
              label="Ir al resumen"
              name={tenant.name}
              logoUrl={tenant.logoUrl}
            />
            <MobileSaveStatus status={saveStatus} />
            {can(session?.role, 'invoices:read') && session?.tenantId ? (
              <ContractInvoiceNotifications tenantId={session.tenantId} userId={session.userId} />
            ) : null}
            <DropdownMenuTrigger>
              <Button
                variant="ghost"
                aria-label="Menú de usuario"
                className="h-auto rounded-full p-1"
              >
                <UserAvatar name={userName} avatarUrl={session?.avatarUrl} />
              </Button>
              {userMenu('bottom end')}
            </DropdownMenuTrigger>
          </AppShellMobileHeader>
          <AppShellMain className="min-h-0 min-w-0 flex-1 overflow-y-auto">
            <div
              className={fullWidth ? 'workspace-topbar workspace-topbar--full' : 'workspace-topbar'}
            >
              <div className="workspace-topbar__row">
                <div className="workspace-topbar__identity">
                  {isInternalPage && !hasProjectBreadcrumb ? (
                    <span className="text-muted-foreground hidden min-w-0 truncate text-xs md:block">
                      {tenant.name}
                      <span aria-hidden="true" className="px-2">
                        /
                      </span>
                      <span className="text-foreground">{section}</span>
                    </span>
                  ) : null}
                  <div ref={setHeadingTarget} className="workspace-topbar__heading" />
                </div>
                <GlobalSearch
                  mode={searchMode}
                  onModeChange={setSearchMode}
                  data={session?.role === 'admin' ? data : undefined}
                  navigation={searchNavigation}
                  recentScope={recentSectionScope(session)}
                />
              </div>
              <div ref={setTabsTarget} className="workspace-topbar__tabs" />
            </div>
            <PlanBanner />
            <SaveStatusNotice status={saveStatus} onRetry={retryStoreSaves} />
            <AppShellContent
              id="main-content"
              tabIndex={-1}
              size={fullWidth ? 'full' : 'wide'}
              className={`w-full p-4 md:px-6 md:py-6 ${fullWidth ? 'max-w-none' : 'workspace-content'}`}
            >
              <NavigationLayoutContext.Provider value={navigationLayout}>
                {children}
              </NavigationLayoutContext.Provider>
            </AppShellContent>
          </AppShellMain>

          <MobileNavigation
            items={navigationLayout.mobile}
            searchOpen={searchMode === 'mobile'}
            onOpenSearch={() => setSearchMode('mobile')}
          />
          <CompanyDialog open={creatingCompany} onClose={() => setCreatingCompany(false)} />
          <ClientFormDialog
            open={activeProposal !== null}
            initialValues={
              activeProposal && !activeProposal.live
                ? {
                    name: activeProposal.values.name ?? '',
                    taxId: activeProposal.values.taxId ?? '',
                    email: activeProposal.values.email ?? '',
                    phone: activeProposal.values.phone ?? '',
                    address: activeProposal.values.address ?? '',
                  }
                : {}
            }
            assistantValues={activeProposal?.live ? activeProposal.values : undefined}
            assistantStreaming={activeProposal?.streaming ?? false}
            onStopAssistant={activeProposal?.stop}
            onClose={() => {
              if (activeProposal) {
                dismissedProposals.current.add(activeProposal.id)
                if (activeProposal.streaming) activeProposal.stop()
              }
              setClientProposal(null)
            }}
            onSaved={(clientId) => {
              if (activeProposal)
                setCompletedClientProposal({
                  id: activeProposal.id,
                  clientId,
                  scope: proposalScope,
                })
              void navigate({ to: '/clientes/$clientId', params: { clientId } })
            }}
          />
        </AppShell>
      </WorkspaceChromeContext.Provider>
    </AiChatProvider>
  )
}
