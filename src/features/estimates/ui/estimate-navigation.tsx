import { Link } from '@tanstack/react-router'

import {
  estimateSectionLabels,
  estimateSections,
  publishedEstimateSectionLabels,
  publishedEstimateSections,
  type EstimateSection,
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

export function focusEstimateCreationSection(section: EstimateSection) {
  const target = document.getElementById(`presupuesto-${section}`)
  if (!target) return
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  target.focus({ preventScroll: true })
  target.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'instant' : 'smooth' })
}

/** Only an in-page jump: never call the router or the unsaved-changes blocker. */
export function EstimateCreationNavigation({
  showConditions,
  showPayment = true,
}: {
  showConditions: boolean
  showPayment?: boolean
}) {
  return (
    <nav aria-label="Secciones del presupuesto" className="flex gap-1">
      {estimateSections
        .filter((id) => (showConditions || id !== 'condiciones') && (showPayment || id !== 'cobro'))
        .map((id) => (
          <a
            key={id}
            href={`#presupuesto-${id}`}
            className="hover:bg-muted hover:text-foreground"
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
              event.preventDefault()
              focusEstimateCreationSection(id)
            }}
          >
            {estimateSectionLabels[id]}
          </a>
        ))}
    </nav>
  )
}
