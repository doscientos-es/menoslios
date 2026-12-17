import { Link } from '@tanstack/react-router'

import type { ProjectListSearch } from '../domain/project-navigation'

export function ProjectBreadcrumb({
  listSearch,
  clientId,
  clientName,
}: {
  listSearch?: ProjectListSearch
  clientId: string
  clientName: string
}) {
  return (
    <nav
      aria-label="Migas de pan"
      className="text-muted-foreground flex min-w-0 items-center gap-2 text-xs"
    >
      <Link
        to="/clientes/$clientId"
        params={{ clientId }}
        className="hover:text-foreground focus-visible:outline-ring inline-flex min-h-10 max-w-[min(45vw,18rem)] items-center rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 md:min-h-7"
      >
        <span className="truncate">{clientName}</span>
      </Link>
      <span aria-hidden="true">/</span>
      <Link
        to="/proyectos"
        search={listSearch ?? {}}
        className="text-foreground hover:text-foreground focus-visible:outline-ring inline-flex min-h-10 items-center rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 md:min-h-7"
      >
        Proyectos
      </Link>
    </nav>
  )
}
