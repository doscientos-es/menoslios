const declaredTerritories = {
  mainland: 'Península',
  balearic: 'Baleares',
  canary: 'Canarias',
  ceuta: 'Ceuta',
  melilla: 'Melilla',
} as const

export const subscriptionTerritories = { ...declaredTerritories, review: 'Por revisar' } as const
export type SubscriptionTerritory = keyof typeof subscriptionTerritories
export type DeclaredSubscriptionTerritory = keyof typeof declaredTerritories

export const subscriptionTerritoryOptions = Object.entries(declaredTerritories)

export function isDeclaredTerritory(value: unknown): value is DeclaredSubscriptionTerritory {
  return typeof value === 'string' && Object.hasOwn(declaredTerritories, value)
}

/** A form suggestion only. The database decides tax eligibility at reservation. */
export function suggestSubscriptionTerritory(
  postalCode: string,
): DeclaredSubscriptionTerritory | null {
  const postal = postalCode.trim()
  if (!/^(0[1-9]|[1-4][0-9]|5[0-2])[0-9]{3}$/.test(postal)) return null
  switch (postal.slice(0, 2)) {
    case '07':
      return 'balearic'
    case '35':
    case '38':
      return 'canary'
    case '51':
      return 'ceuta'
    case '52':
      return 'melilla'
    default:
      return 'mainland'
  }
}
