import { Link } from '@tanstack/react-router'

import {
  clientSectionLabels,
  clientSections,
  type ClientSection,
} from '../domain/client-navigation'

export function ClientNavigation({
  clientId,
  section,
  showRelevo,
  showSolicitudes,
}: {
  clientId: string
  section: ClientSection
  showRelevo: boolean
  showSolicitudes: boolean
}) {
  const sections = clientSections.filter(
    (id) => (id !== 'relevo' || showRelevo) && (id !== 'solicitudes' || showSolicitudes),
  )
  return (
    <nav aria-label="Secciones de la ficha del cliente" className="flex gap-1">
      {sections.map((id) => (
        <Link
          key={id}
          to="/clientes/$clientId"
          params={{ clientId }}
          search={{ seccion: id }}
          aria-current={section === id ? 'page' : undefined}
          className="hover:bg-muted hover:text-foreground"
        >
          {clientSectionLabels[id]}
        </Link>
      ))}
    </nav>
  )
}
