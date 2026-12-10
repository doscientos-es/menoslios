import type { SearchItem } from '../domain/search'

export function workspaceSearchActions({
  canCreateClient,
  canCreateEstimate,
  canCreateLedgerEntry,
}: {
  canCreateClient: boolean
  canCreateEstimate: boolean
  canCreateLedgerEntry: boolean
}): SearchItem[] {
  const actions: SearchItem[] = []
  if (canCreateEstimate) {
    actions.push({
      id: 'action:estimate',
      title: 'Nuevo presupuesto',
      category: 'Acciones',
      keywords: 'crear propuesta oferta cotización',
      target: {
        to: '/presupuestos/nuevo',
        search: { clientId: '', title: '', format: 'sections', purpose: 'contract' },
      },
      shortcut: 'g n',
    })
  }
  if (canCreateClient) {
    actions.push({
      id: 'action:client',
      title: 'Nuevo cliente',
      category: 'Acciones',
      keywords: 'crear añadir alta cliente',
      target: { to: '/clientes/nuevo' },
    })
  }
  if (canCreateLedgerEntry) {
    actions.push(
      {
        id: 'action:expense',
        title: 'Añadir gasto',
        category: 'Acciones',
        keywords: 'registrar coste apunte contabilidad compra',
        target: { to: '/contabilidad', search: { tab: 'apuntes', nuevo: 'expense' } },
      },
      {
        id: 'action:income',
        title: 'Añadir ingreso',
        category: 'Acciones',
        keywords: 'registrar apunte contabilidad ingreso',
        target: { to: '/contabilidad', search: { tab: 'apuntes', nuevo: 'income' } },
      },
    )
  }
  return actions
}
