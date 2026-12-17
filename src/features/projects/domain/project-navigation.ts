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

export const validateProjectListSearch = (search: Record<string, unknown>) => ({
  ...(typeof search.q === 'string' ? { q: search.q } : {}),
  ...(search.estado === 'active' ||
  search.estado === 'pending' ||
  search.estado === 'planned' ||
  search.estado === 'in_progress' ||
  search.estado === 'completed' ||
  search.estado === 'canceled' ||
  search.estado === 'all'
    ? {
        estado: search.estado as
          | 'active'
          | 'pending'
          | 'planned'
          | 'in_progress'
          | 'completed'
          | 'canceled'
          | 'all',
      }
    : {}),
  ...(search.tipo === 'contract' || search.tipo === 'work' || search.tipo === 'all'
    ? { tipo: search.tipo as 'contract' | 'work' | 'all' }
    : {}),
  ...(typeof search.responsable === 'string' ? { responsable: search.responsable } : {}),
  ...(Number.isInteger(search.pagina) && Number(search.pagina) > 0
    ? { pagina: Number(search.pagina) }
    : {}),
})
export type ProjectListSearch = ReturnType<typeof validateProjectListSearch>
export type ProjectSearch = ProjectListSearch & {
  seccion?: ProjectSection
}

/** Unknown sections are dropped so old or mistyped links land on the summary. */
export function validateProjectSearch(search: Record<string, unknown>): ProjectSearch {
  const seccion = projectSections.find((section) => section === search.seccion)
  return { ...validateProjectListSearch(search), ...(seccion ? { seccion } : {}) }
}
