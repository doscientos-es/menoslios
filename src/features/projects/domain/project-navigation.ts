export const projectSections = [
  'resumen',
  'planificacion',
  'partes',
  'economia',
  'historial',
] as const
export type ProjectSection = (typeof projectSections)[number]

export const projectSectionLabels: Record<ProjectSection, string> = {
  resumen: 'Resumen',
  planificacion: 'Planificación',
  partes: 'Partes de trabajo',
  economia: 'Economía',
  historial: 'Historial',
}

export type ProjectSearch = {
  seccion?: ProjectSection
}

/** Unknown sections are dropped so old or mistyped links land on the summary. */
export function validateProjectSearch(search: Record<string, unknown>): ProjectSearch {
  const seccion = projectSections.find((section) => section === search.seccion)
  return seccion ? { seccion } : {}
}
