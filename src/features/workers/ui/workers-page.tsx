import { Badge, Button } from '@doscientos/ui'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useState } from 'react'

import { can, useSession } from '@/features/auth'
import { TeamSection } from '@/features/settings/ui/team-section'
import { StaffFunctionsSection, StaffSchedulesPage } from '@/features/staff-schedules'
import { WorkTeamForm, WorkTeamsSection, workTeamsQuery } from '@/features/work-teams'
import { ContentLoading } from '@/shared/ui/content-states'
import { WorkspacePageHeading, WorkspacePageTabs } from '@/shared/ui/workspace-page-chrome'

import { useWorkersData } from '../application/use-workers-data'
import { TeamCalendar } from './team-calendar'
import { WorkerDocuments } from './worker-documents'
import { WorkerVacations } from './worker-vacations'
import { WorkersNavigation, WorkersPlanningActions } from './workers-navigation'

export function WorkersPage() {
  const session = useSession()
  if (!session?.tenantId) return <p>Selecciona una empresa.</p>
  return <WorkersContent key={session.tenantId} tenantId={session.tenantId} />
}

function WorkersContent({ tenantId }: { tenantId: string }) {
  const session = useSession()
  const search = useSearch({ from: '/trabajadores' })
  const navigate = useNavigate({ from: '/trabajadores' })
  const data = useWorkersData(tenantId)
  const cache = useQueryClient()
  const [editingTeam, setEditingTeam] = useState(false)
  const team = search.equipo ? data.teams.find((item) => item.id === search.equipo) : undefined
  const person = search.persona
    ? data.people.find((item) => item.userId === search.persona)
    : undefined
  const scoped = Boolean(search.equipo || search.persona)
  const requested = search.vista ?? 'personas'
  const showCalendar = Boolean(can(session?.role, 'vacations:manage'))
  const showDocuments = Boolean(person && can(session?.role, 'team:manage'))
  const view =
    (requested === 'documentos' && !showDocuments) ||
    (requested === 'calendario' && !showCalendar) ||
    (scoped &&
      !['personas', 'calendario', 'horarios', 'vacaciones', 'documentos'].includes(requested))
      ? 'personas'
      : requested
  const memberIds = person ? [person.userId] : team?.memberIds
  const title = person ? person.fullName || person.email : (team?.name ?? 'Trabajadores')
  const activeTeams = data.teams.filter((item) => !item.archived)
  const personTeams = person
    ? activeTeams.filter((group) => group.memberIds.includes(person.userId))
    : []

  if (data.pending) return <ContentLoading label="Cargando trabajadores y equipos…" layout="rows" />
  if (data.failed)
    return (
      <div role="alert" className="space-y-3">
        <p>No se pudieron cargar los trabajadores y equipos.</p>
        <Button onPress={data.retry}>Reintentar</Button>
      </div>
    )
  if (scoped && !team && !person)
    return (
      <div className="space-y-3">
        <h1 className="text-xl font-semibold">No se encontró esta ficha</h1>
        <p>Puede que la persona ya no pertenezca a la empresa o el equipo no esté disponible.</p>
        <Link to="/trabajadores" className="text-primary hover:underline">
          Volver a Trabajadores
        </Link>
      </div>
    )

  return (
    <div className="min-w-0 space-y-6">
      {scoped ? (
        <nav
          aria-label="Ruta de trabajadores"
          className="text-muted-foreground flex flex-wrap gap-2 text-sm"
        >
          <Link to="/trabajadores" className="hover:text-foreground">
            Trabajadores
          </Link>
          <span aria-hidden="true">/</span>
          {team ? (
            <>
              <Link
                to="/trabajadores"
                search={{ vista: 'equipos' }}
                className="hover:text-foreground"
              >
                Equipos
              </Link>
              <span aria-hidden="true">/</span>
            </>
          ) : null}
          <span aria-current="page" className="text-foreground">
            {title}
          </span>
        </nav>
      ) : null}
      <WorkspacePageHeading
        title={title}
        actions={
          team ? (
            <Button variant="outline" onPress={() => setEditingTeam(true)}>
              Editar equipo
            </Button>
          ) : null
        }
      />
      <WorkspacePageTabs>
        <WorkersNavigation
          search={search}
          view={view}
          scoped={scoped}
          showDocuments={showDocuments}
          showCalendar={showCalendar}
        />
      </WorkspacePageTabs>
      {(person && view !== 'personas') || team?.description || team?.archived ? (
        <div className="space-y-2">
          {(person && view !== 'personas') || team?.description ? (
            <p className="text-muted-foreground max-w-2xl text-sm">
              {person ? person.email : team?.description}
            </p>
          ) : null}
          {team?.archived ? <Badge variant="neutral">Equipo archivado</Badge> : null}
        </div>
      ) : null}
      {person && view !== 'personas' ? (
        <section aria-label="Equipos de la persona" className="space-y-2">
          <h2 className="text-sm font-semibold">Equipos</h2>
          {personTeams.length ? (
            <div className="flex flex-wrap gap-2">
              {personTeams.map((group) => (
                <Link
                  key={group.id}
                  to="/trabajadores"
                  search={{ equipo: group.id }}
                  className="border-border hover:bg-muted rounded-full border px-3 py-1 text-xs"
                >
                  {group.name} →
                </Link>
              ))}
            </div>
          ) : (
            <p className="text-muted-foreground text-sm">Sin equipos asignados.</p>
          )}
        </section>
      ) : null}
      {view === 'personas' ? (
        <TeamSection
          key={search.persona ?? search.equipo ?? 'company'}
          tenantId={tenantId}
          memberIds={memberIds}
          personId={person?.userId}
          personTeams={personTeams}
          showInviteLink={!scoped}
        />
      ) : null}
      {person && view === 'documentos' && showDocuments ? (
        <WorkerDocuments key={person.userId} tenantId={tenantId} workerId={person.userId} />
      ) : null}
      {view === 'equipos' ? (
        <WorkTeamsSection
          tenantId={tenantId}
          people={data.people.map((item) => ({
            id: item.userId,
            label: item.fullName || item.email,
          }))}
        />
      ) : null}
      {view === 'calendario' && session?.userId ? (
        <TeamCalendar
          tenantId={tenantId}
          userId={session.userId}
          search={search}
          people={data.people}
          teams={data.teams}
          memberIds={memberIds}
          onSearchChange={(nextSearch) =>
            void navigate({ to: '/trabajadores', search: nextSearch })
          }
        />
      ) : null}
      {showCalendar && (view === 'horarios' || view === 'vacaciones') ? (
        <WorkersPlanningActions search={search} view={view} />
      ) : null}
      {view === 'horarios' ? (
        <StaffSchedulesPage
          key={`${search.persona ?? search.equipo ?? 'company'}:${search.fecha ?? ''}`}
          memberIds={memberIds}
          initialDate={search.fecha}
          title={scoped ? `Horario · ${title}` : 'Horarios de la empresa'}
          embedded
        />
      ) : null}
      {view === 'vacaciones' ? (
        <WorkerVacations
          key={search.persona ?? search.equipo ?? 'company'}
          memberIds={memberIds}
          people={data.people}
          teams={data.teams}
          tabControl={{
            tab: search.ausencias === 'calendario' ? 'calendar' : 'pending',
            onChange: (next) => {
              const ausencias = next === 'calendar' ? 'calendario' : 'solicitudes'
              if (ausencias === (search.ausencias ?? 'solicitudes')) return
              void navigate({ search: { ...search, vista: 'vacaciones', ausencias } })
            },
          }}
        />
      ) : null}
      {view === 'funciones' ? <StaffFunctionsSection tenantId={tenantId} embedded /> : null}
      {editingTeam && team ? (
        <WorkTeamForm
          key={team.id}
          tenantId={tenantId}
          team={team}
          people={data.people.map((item) => ({
            id: item.userId,
            label: item.fullName || item.email,
          }))}
          onCancel={() => setEditingTeam(false)}
          onSaved={async () => {
            await cache.invalidateQueries({ queryKey: workTeamsQuery(tenantId).queryKey })
            setEditingTeam(false)
          }}
        />
      ) : null}
    </div>
  )
}
