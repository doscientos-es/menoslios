import { can, type Permission, type Role } from '@/features/auth/domain/permissions'

export type NavTo =
  | '/'
  | '/presupuestos'
  | '/clientes'
  | '/calendario'
  | '/trabajos'
  | '/proyectos'
  | '/trabajadores'
  | '/contratos'
  | '/vacaciones'
  | '/catalogo'
  | '/proveedores'
  | '/facturas'
  | '/contabilidad'
  | '/ajustes'
  | '/personalizar'
  | '/superadmin'
  | '/mi-jornada'
  | '/mis-vacaciones'
  | '/horarios'

export type NavigationIcon =
  | 'home'
  | 'estimates'
  | 'clients'
  | 'invoices'
  | 'catalog'
  | 'ledger'
  | 'work'
  | 'visits'
  | 'myDay'
  | 'mySchedule'
  | 'myAbsences'
  | 'contracts'
  | 'settings'
  | 'personalize'

export type NavigationItem = {
  to: NavTo
  label: string
  icon: NavigationIcon
  mobileLabel?: string
  canHide?: boolean
}

type NavigationGroup = {
  id: string
  label: string
  items: readonly NavigationItem[]
}

type NavigationAccess = {
  role: Role | null | undefined
  hasPlatformAccess: boolean
  hasProcurementModule: boolean
  hasStaffModule: boolean
}

const navigationGroups: readonly NavigationGroup[] = [
  {
    id: 'general',
    label: 'General',
    items: [
      { to: '/', label: 'Resumen', icon: 'home' },
      { to: '/mi-jornada', label: 'Mi jornada', icon: 'myDay' },
      { to: '/calendario', label: 'Calendario', icon: 'visits' },
      { to: '/horarios', label: 'Mi horario', icon: 'mySchedule' },
      { to: '/mis-vacaciones', label: 'Mis ausencias', icon: 'myAbsences' },
    ],
  },
  {
    id: 'sales',
    label: 'Ventas',
    items: [
      { to: '/presupuestos', label: 'Presupuestos', mobileLabel: 'Presup.', icon: 'estimates' },
      { to: '/contratos', label: 'Contratos', icon: 'contracts' },
      { to: '/clientes', label: 'Clientes', icon: 'clients', canHide: false },
      { to: '/catalogo', label: 'Catálogo', icon: 'catalog' },
      { to: '/proveedores', label: 'Proveedores', icon: 'clients' },
    ],
  },
  {
    id: 'operations',
    label: 'Operaciones',
    items: [
      { to: '/proyectos', label: 'Proyectos', icon: 'work' },
      { to: '/trabajadores', label: 'Trabajadores', icon: 'clients' },
    ],
  },
  {
    id: 'finance',
    label: 'Finanzas',
    items: [
      { to: '/facturas', label: 'Facturas', icon: 'invoices' },
      { to: '/contabilidad', label: 'Contabilidad', icon: 'ledger' },
    ],
  },
  {
    id: 'account',
    label: 'Cuenta',
    items: [
      { to: '/personalizar', label: 'Personalizar', icon: 'personalize' },
      { to: '/superadmin', label: 'Superadmin', icon: 'settings' },
    ],
  },
]

/** Existing mobile shortcuts, resolved against the links visible to this account. */
export const mobileDefaults: readonly NavTo[] = [
  '/',
  '/presupuestos',
  '/clientes',
  '/calendario',
  '/contratos',
  '/trabajadores',
  '/facturas',
  '/catalogo',
  '/contabilidad',
]

const settingsItem: NavigationItem = { to: '/ajustes', label: 'Ajustes', icon: 'settings' }

/** UI visibility only; backend authorization remains authoritative. */
const requiredPermissions: Partial<Record<NavTo, Permission>> = {
  '/clientes': 'clients:read',
  '/trabajadores': 'team:manage',
  '/calendario': 'calendar:global',
  '/proyectos': 'work:read',
  '/horarios': 'settings:personal',
  '/mi-jornada': 'visits:assigned',
  '/mis-vacaciones': 'vacations:request',
  '/contratos': 'contracts:read',
  '/vacaciones': 'vacations:manage',
  '/facturas': 'invoices:read',
  '/contabilidad': 'ledger:read',
  '/catalogo': 'catalog:read',
  '/proveedores': 'catalog:read',
  '/ajustes': 'settings:write',
  '/personalizar': 'settings:personal',
}

export function resolveNavigation(access: NavigationAccess) {
  const isAllowed = (item: NavigationItem) => {
    if (item.to === '/superadmin') return access.hasPlatformAccess
    if (item.to === '/proveedores' && !access.hasProcurementModule) return false
    if (item.to === '/trabajadores' && !access.hasStaffModule) return false
    const permission = requiredPermissions[item.to]
    return !permission || can(access.role, permission)
  }

  const groups = navigationGroups
    .map((group) => ({ ...group, items: group.items.filter(isAllowed) }))
    .filter((group) => group.items.length > 0)
  const canSeeSettings = isAllowed(settingsItem)
  const choices = [
    ...groups.flatMap((group) => group.items).filter((item) => item.to !== '/superadmin'),
    ...(canSeeSettings ? [settingsItem] : []),
  ]

  return { groups, choices, canSeeSettings }
}
