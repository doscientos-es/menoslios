import { Link } from '@tanstack/react-router'

export function ProjectBreadcrumb({
  clientId,
  clientName,
}: {
  clientId: string
  clientName: string
}) {
  return (
    <nav
      aria-label="Migas de pan"
      className="text-muted-foreground flex min-w-0 items-center gap-2 text-sm"
    >
      <Link
        to="/clientes/$clientId"
        params={{ clientId }}
        className="hover:text-foreground focus-visible:outline-ring min-h-9 max-w-[min(45vw,18rem)] truncate rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        {clientName}
      </Link>
      <span aria-hidden="true">/</span>
      <Link
        to="/proyectos"
        className="text-foreground hover:text-foreground focus-visible:outline-ring inline-flex min-h-9 items-center rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        Proyectos
      </Link>
    </nav>
  )
}
