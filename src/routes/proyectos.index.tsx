import { createFileRoute } from '@tanstack/react-router'

import { requirePermission } from '@/features/auth'
import { ProjectsPage } from '@/features/projects'
import { validateProjectListSearch } from '@/features/projects/domain/project-navigation'

export const Route = createFileRoute('/proyectos/')({
  beforeLoad: requirePermission('work:read'),
  validateSearch: validateProjectListSearch,
  component: ProjectsPage,
})
