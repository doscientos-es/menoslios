import { ArrowLeftIcon } from '@phosphor-icons/react'
import { Link } from '@tanstack/react-router'

import {
  isWorkerPlanningView,
  type WorkerPlanningView,
  type WorkersSearch,
  type WorkerView,
} from '../domain/worker-navigation'

const labels: Record<WorkerView, string> = {
  personas: 'Personas',
  equipos: 'Equipos',
  calendario: 'Calendario del equipo',
  horarios: 'Horarios',
  vacaciones: 'Vacaciones',
  funciones: 'Funciones',
  documentos: 'Documentos',
}

export function WorkersNavigation({
  search,
  view,
  scoped,
  showDocuments,
  showCalendar = true,
}: {
  search: WorkersSearch
  view: WorkerView
  scoped: boolean
  showDocuments: boolean
  showCalendar?: boolean
}) {
  const planningTabs: WorkerView[] = showCalendar ? ['calendario'] : ['horarios', 'vacaciones']
  const views: WorkerView[] = scoped
    ? ['personas', ...planningTabs, ...(showDocuments ? (['documentos'] as const) : [])]
    : ['personas', 'equipos', ...planningTabs, 'funciones']
  return (
    <nav
      aria-label={scoped ? 'Secciones de la ficha' : 'Secciones de trabajadores'}
      className="flex gap-1"
    >
      {views.map((id) => (
        <Link
          key={id}
          to="/trabajadores"
          search={{ ...search, vista: id }}
          aria-current={
            view === id
              ? 'page'
              : id === 'calendario' && isWorkerPlanningView(view)
                ? 'location'
                : undefined
          }
          className="hover:bg-muted hover:text-foreground"
        >
          {id === 'personas' && search.persona ? 'Ficha' : labels[id]}
        </Link>
      ))}
    </nav>
  )
}

const planningActions: { view: WorkerPlanningView; label: string }[] = [
  { view: 'calendario', label: 'Volver al calendario del equipo' },
  { view: 'horarios', label: 'Editar horarios laborales' },
  { view: 'vacaciones', label: 'Gestionar vacaciones y ausencias' },
]

export function WorkersPlanningActions({
  search,
  view,
}: {
  search: WorkersSearch
  view: WorkerPlanningView
}) {
  return (
    <nav aria-label="Gestión de la planificación del equipo" className="flex flex-wrap gap-2">
      {planningActions
        .filter((action) => action.view !== view)
        .map((action) => (
          <Link
            key={action.view}
            to="/trabajadores"
            search={{ ...search, vista: action.view }}
            className="border-border bg-background hover:bg-muted focus-visible:ring-ring inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium focus-visible:ring-2"
          >
            {action.view === 'calendario' ? <ArrowLeftIcon aria-hidden="true" /> : null}
            {action.label}
          </Link>
        ))}
    </nav>
  )
}
