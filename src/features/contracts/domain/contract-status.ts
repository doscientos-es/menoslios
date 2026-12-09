// Keep the persisted lifecycle: scheduling and billing depend on these values.
// Only an active contract is operational; every other state is inactive, but
// the badge shows the real state (Borrador, Pausado, Caducado, Cancelado)
// instead of collapsing them all into "Inactivo".
export const contractStatusLabels = {
  draft: 'Borrador',
  active: 'Activo',
  paused: 'Pausado',
  expired: 'Caducado',
  canceled: 'Cancelado',
} as const

export type ContractStatus = keyof typeof contractStatusLabels
export type ContractStatusFilter = 'all' | 'active' | 'inactive'
