import { Link } from '@tanstack/react-router'

import {
  projectSectionLabels,
  projectSections,
  type ProjectSection,
} from '../domain/project-navigation'

export function ProjectNavigation({
  estimateId,
  section,
}: {
  estimateId: string
  section: ProjectSection
}) {
  return (
    <nav aria-label="Secciones del proyecto" className="flex gap-1">
      {projectSections.map((id) => (
        <Link
          key={id}
          from="/proyectos/$estimateId"
          to="/proyectos/$estimateId"
          params={{ estimateId }}
          search={(prev) => ({ ...prev, seccion: id })}
          aria-current={section === id ? 'page' : undefined}
          className="hover:bg-muted hover:text-foreground"
        >
          {projectSectionLabels[id]}
        </Link>
      ))}
    </nav>
  )
}
