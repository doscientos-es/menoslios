import { createFileRoute } from '@tanstack/react-router'

import { requirePermission } from '@/features/auth'
import { ProjectDetailPage } from '@/features/projects'

export const Route = createFileRoute('/proyectos/$estimateId')({
  beforeLoad: requirePermission('work:read'),
  component: ProjectDetailRoute,
})

function ProjectDetailRoute() {
  const { estimateId } = Route.useParams()
  return <ProjectDetailPage estimateId={estimateId} />
}
