import { Link } from '@tanstack/react-router'

import {
  estimateSectionLabels,
  estimateSections,
  publishedEstimateSectionLabels,
  publishedEstimateSections,
  type EstimateSectionId,
} from '../domain/estimate-navigation'

const sectionLabels: Record<EstimateSectionId, string> = {
  ...estimateSectionLabels,
  ...publishedEstimateSectionLabels,
}

export function EstimateNavigation({
  estimateId,
  section,
  mode,
  showConditions,
}: {
  estimateId: string
  section: EstimateSectionId
  mode: 'draft' | 'published'
  showConditions?: boolean
}) {
  const sections: readonly EstimateSectionId[] =
    mode === 'draft'
      ? estimateSections.filter((id) => showConditions || id !== 'condiciones')
      : publishedEstimateSections
  return (
    <nav
      aria-label={
        mode === 'draft' ? 'Secciones del presupuesto' : 'Secciones del presupuesto publicado'
      }
      className="flex gap-1"
    >
      {sections.map((id) => (
        <Link
          key={id}
          to="/presupuestos/$estimateId"
          params={{ estimateId }}
          search={{ seccion: id }}
          aria-current={section === id ? 'page' : undefined}
          className="hover:bg-muted hover:text-foreground"
        >
          {sectionLabels[id]}
        </Link>
      ))}
    </nav>
  )
}
