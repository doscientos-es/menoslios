import { moveDays } from '@/shared/lib/date-range'

export const contractExpiryOptions = [
  { value: 'all', label: 'Todos los vencimientos' },
  { value: '30', label: 'Próximos 30 días' },
  { value: '60', label: 'Próximos 60 días' },
  { value: 'expired', label: 'Fecha de fin pasada' },
  { value: 'indefinite', label: 'Sin fecha de fin' },
] as const

export type ContractExpiryFilter = (typeof contractExpiryOptions)[number]['value']
export type ContractExpiryWindow =
  | { kind: 'upcoming'; from: string; until: string }
  | { kind: 'expired'; before: string }
  | { kind: 'indefinite' }

export const contractRenewalModeLabels = {
  pending: 'Renovación por definir',
  manual: 'Renovación manual',
  automatic: 'Renovación automática',
} as const

export function isContractExpiryFilter(value: string): value is ContractExpiryFilter {
  return contractExpiryOptions.some((option) => option.value === value)
}

/** The end date remains effective all day. Both endpoints of upcoming windows are included. */
export function contractExpiryWindow(
  filter: ContractExpiryFilter,
  today: string,
): ContractExpiryWindow | undefined {
  switch (filter) {
    case '30':
    case '60':
      return { kind: 'upcoming', from: today, until: moveDays(today, Number(filter)) }
    case 'expired':
      return { kind: 'expired', before: today }
    case 'indefinite':
      return { kind: 'indefinite' }
    case 'all':
      return undefined
  }
}

export function contractExpiryLabel(endsOn: string, today: string) {
  if (endsOn < today) return 'Fecha de fin pasada'
  if (endsOn === today) return 'Termina hoy'
  return 'Fecha de fin'
}
