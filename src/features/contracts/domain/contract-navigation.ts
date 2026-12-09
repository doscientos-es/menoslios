export const contractSections = [
  'resumen',
  'trabajos',
  'documento',
  'finanzas',
  'actividad',
] as const
export type ContractSection = (typeof contractSections)[number]

export const contractSectionLabels: Record<ContractSection, string> = {
  resumen: 'Resumen',
  trabajos: 'Trabajos',
  documento: 'Documento',
  finanzas: 'Facturación',
  actividad: 'Planificación e historial',
}

export type ContractSearch = {
  seccion?: ContractSection
}

/** Unknown sections are dropped so old or mistyped links land on the summary. */
export function validateContractSearch(search: Record<string, unknown>): ContractSearch {
  const seccion = contractSections.find((section) => section === search.seccion)
  return seccion ? { seccion } : {}
}
