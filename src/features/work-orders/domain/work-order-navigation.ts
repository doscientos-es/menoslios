export const workOrderTabs = [
  'resumen',
  'planificacion',
  'estructura',
  'costes',
  'historial',
] as const
export type WorkOrderTab = (typeof workOrderTabs)[number]

export const workOrderTabLabels: Record<WorkOrderTab, string> = {
  resumen: 'Resumen',
  planificacion: 'Planificación',
  estructura: 'Estructura',
  costes: 'Costes',
  historial: 'Historial',
}

export type WorkOrderSearch = {
  seccion?: WorkOrderTab
}

/** Unknown sections are dropped so old or mistyped links land on the summary. */
export function validateWorkOrderSearch(search: Record<string, unknown>): WorkOrderSearch {
  const seccion = workOrderTabs.find((candidate) => candidate === search.seccion)
  return seccion ? { seccion } : {}
}
