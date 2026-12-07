import { createFileRoute } from '@tanstack/react-router'

import { requirePermission } from '@/features/auth'
import { ProjectsPage } from '@/features/projects'

export const Route = createFileRoute('/proyectos/')({
  beforeLoad: requirePermission('work:read'),
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search.q === 'string' ? { q: search.q } : {}),
    ...(search.estado === 'active' ||
    search.estado === 'completed' ||
    search.estado === 'canceled' ||
    search.estado === 'all'
      ? { estado: search.estado }
      : {}),
    ...(search.tipo === 'contract' || search.tipo === 'work' || search.tipo === 'all'
      ? { tipo: search.tipo }
      : {}),
    ...(typeof search.responsable === 'string' ? { responsable: search.responsable } : {}),
    ...(Number.isInteger(search.pagina) && Number(search.pagina) > 0
      ? { pagina: Number(search.pagina) }
      : {}),
  }),
  component: ProjectsPage,
})
