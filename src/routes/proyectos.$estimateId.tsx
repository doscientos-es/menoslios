import { createFileRoute } from '@tanstack/react-router'

import { requirePermission } from '@/features/auth'
import { ProjectDetailPage } from '@/features/projects'
import { validateProjectSearch } from '@/features/projects/domain/project-navigation'

export const Route = createFileRoute('/proyectos/$estimateId')({
  beforeLoad: requirePermission('work:read'),
  validateSearch: validateProjectSearch,
  component: ProjectDetailRoute,
})

function ProjectDetailRoute() {
  const { estimateId } = Route.useParams()
  return <ProjectDetailPage estimateId={estimateId} />
}
