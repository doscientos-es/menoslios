export const clientSections = ['ficha', 'centros', 'visitas', 'relevo', 'solicitudes'] as const
export type ClientSection = (typeof clientSections)[number]

export const clientSectionLabels: Record<ClientSection, string> = {
  ficha: 'Ficha',
  centros: 'Centros',
  visitas: 'Visitas',
  relevo: 'Relevo',
  solicitudes: 'Solicitudes',
}

export type ClientSearch = {
  seccion?: ClientSection
}

/** Unknown sections are dropped so old or mistyped links land on the ficha. */
export function validateClientSearch(search: Record<string, unknown>): ClientSearch {
  const seccion = clientSections.find((section) => section === search.seccion)
  return seccion ? { seccion } : {}
}
