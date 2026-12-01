type ServiceLocationAddress = { id: string; address: string }

function normalizeAddress(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
}

/** Selects an exact address match, or the sole available service location. */
export function matchServiceLocation(
  locations: readonly ServiceLocationAddress[],
  address: string,
): string | null {
  const normalizedAddress = normalizeAddress(address)
  if (normalizedAddress) {
    const matches = locations.filter(
      (location) => normalizeAddress(location.address) === normalizedAddress,
    )
    if (matches.length === 1) return matches.at(0)?.id ?? null
  }
  return locations.length === 1 ? (locations.at(0)?.id ?? null) : null
}
