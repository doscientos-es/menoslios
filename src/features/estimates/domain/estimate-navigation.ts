import type { NewEstimateField } from './new-estimate'

export const estimateSections = ['datos', 'partidas', 'cobro', 'condiciones'] as const
export type EstimateSection = (typeof estimateSections)[number]

export const estimateSectionLabels: Record<EstimateSection, string> = {
  datos: 'Datos',
  partidas: 'Partidas',
  cobro: 'Cobro',
  condiciones: 'Condiciones',
}

export const publishedEstimateSections = ['documento', 'gestion'] as const
export type PublishedEstimateSection = (typeof publishedEstimateSections)[number]

export const publishedEstimateSectionLabels: Record<PublishedEstimateSection, string> = {
  documento: 'Documento',
  gestion: 'Gestión',
}

export type EstimateSectionId = EstimateSection | PublishedEstimateSection

export type EstimateSearch = {
  seccion?: EstimateSectionId
}

/** Unknown sections are dropped so old or mistyped links land on the first tab. */
export function validateEstimateSearch(search: Record<string, unknown>): EstimateSearch {
  const seccion = [...estimateSections, ...publishedEstimateSections].find(
    (section) => section === search.seccion,
  )
  return seccion ? { seccion } : {}
}

/** The requested tab, clamped to the tabs the current mode actually has. */
export function resolveEstimateSection(
  section: EstimateSectionId | undefined,
  mode: 'draft',
  showConditions?: boolean,
): EstimateSection
export function resolveEstimateSection(
  section: EstimateSectionId | undefined,
  mode: 'published',
): PublishedEstimateSection
export function resolveEstimateSection(
  section: EstimateSectionId | undefined,
  mode: 'draft' | 'published',
  showConditions = true,
): EstimateSection | PublishedEstimateSection {
  if (mode === 'draft') {
    const list = showConditions
      ? estimateSections
      : estimateSections.filter((item) => item !== 'condiciones')
    return list.find((item) => item === section) ?? 'datos'
  }
  return publishedEstimateSections.find((item) => item === section) ?? 'documento'
}

/** Creation-time validation problems live in the tab that shows the field. */
export function estimateSectionForField(field: NewEstimateField): EstimateSection {
  switch (field) {
    case 'client':
    case 'title':
    case 'validUntil':
      return 'datos'
    case 'price':
    case 'lines':
    case 'sections':
      return 'partidas'
  }
}
