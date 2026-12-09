import { Badge, Card, CardContent, Input } from '@doscientos/ui'
import { FolderOpen } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'

import { statusVariant } from '@/shared/domain/status'
import { SelectField } from '@/shared/ui/form'
import { EmptyPanel } from '@/shared/ui/page-states'
import { TablePagination, usePagination } from '@/shared/ui/use-pagination'

import {
  accountingProjectsQuery,
  projectSummaryQuery,
} from '../application/accounting-project-queries'
import { projectIsActive, type AccountingProject } from '../domain/accounting-project'
import { AccountingProjectDetail } from './accounting-project-detail'
import { ProjectFinancialSummary } from './project-financial-summary'
import { ProjectLoadError } from './project-load-error'

function ProjectCard({ tenantId, project }: { tenantId: string; project: AccountingProject }) {
  const query = useQuery(projectSummaryQuery(tenantId, project.id))
  return (
    <Card>
      <CardContent className="space-y-4 p-4 sm:p-5">
        <Link
          to="/contabilidad"
          search={{ tab: 'proyectos', project: project.id }}
          className="focus-visible:ring-ring block min-w-0 rounded-md outline-none focus-visible:ring-2"
        >
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-primary font-semibold break-words hover:underline">
                {project.title}
              </h2>
              <p className="text-muted-foreground mt-1 text-sm break-words">
                {project.number} · {project.clientName}
              </p>
            </div>
            <Badge
              variant={
                project.targets.length === 0
                  ? statusVariant('pending')
                  : projectIsActive(project)
                    ? statusVariant('inProgress')
                    : statusVariant('archived')
              }
            >
              {project.targets.length === 0
                ? 'Pendiente de iniciar'
                : projectIsActive(project)
                  ? 'En curso'
                  : 'Finalizado o inactivo'}
            </Badge>
          </div>
          {query.isPending ? (
            <output className="text-muted-foreground text-sm">Cargando rentabilidad…</output>
          ) : null}
          {query.data ? <ProjectFinancialSummary amounts={query.data} /> : null}
          <p className="text-primary mt-4 text-sm font-medium">Ver ingresos y gastos →</p>
        </Link>
        {query.isError ? <ProjectLoadError retry={() => void query.refetch()} /> : null}
        {query.data && !query.data.costsReviewed ? (
          <p className="text-muted-foreground text-xs">
            Revisión de costes pendiente. El margen aún no es calculable.
          </p>
        ) : null}
        {query.data?.hasContracts ? (
          <p className="text-muted-foreground text-xs">
            Margen provisional del contrato según facturación y costes registrados.
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}

export function AccountingProjects({
  tenantId,
  selectedProjectId,
}: {
  tenantId: string
  selectedProjectId: string | undefined
}) {
  const query = useQuery(accountingProjectsQuery(tenantId))
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('active')
  const term = search.trim().toLocaleLowerCase('es')
  const projects = (query.data ?? []).filter(
    (project) =>
      (status === 'all' || projectIsActive(project)) &&
      `${project.title} ${project.number} ${project.clientName}`
        .toLocaleLowerCase('es')
        .includes(term),
  )
  const pager = usePagination(projects, `${tenantId}|${term}|${status}`)
  if (query.isPending)
    return <output className="text-muted-foreground text-sm">Cargando proyectos…</output>
  if (query.isError) return <ProjectLoadError retry={() => void query.refetch()} />
  if (selectedProjectId) {
    const project = query.data.find((item) => item.id === selectedProjectId)
    return project ? (
      <AccountingProjectDetail key={project.id} tenantId={tenantId} project={project} />
    ) : (
      <EmptyPanel
        icon={<FolderOpen />}
        title="Proyecto no disponible"
        description="Este presupuesto no está aceptado o no pertenece a la empresa activa."
      >
        <Link to="/contabilidad" search={{ tab: 'proyectos' }} className="text-primary underline">
          Volver a proyectos
        </Link>
      </EmptyPanel>
    )
  }
  return (
    <section className="space-y-4" aria-label="Proyectos">
      <p className="text-muted-foreground text-sm">
        Presupuestos aceptados y su rentabilidad acumulada. Los importes de facturación y costes no
        incluyen IVA. Los gastos generales sin imputar quedan fuera del cálculo.
      </p>
      <div className="flex flex-wrap gap-3">
        <Input
          aria-label="Buscar proyectos"
          placeholder="Buscar por proyecto, presupuesto o cliente"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="min-w-0 flex-1 basis-64"
        />
        <SelectField
          label="Estado de los proyectos"
          hideLabel
          searchable={false}
          value={status}
          onChange={setStatus}
          options={[
            { value: 'active', label: 'En curso y pendientes' },
            { value: 'all', label: 'Todos los proyectos' },
          ]}
        />
      </div>
      {projects.length === 0 ? (
        <EmptyPanel
          icon={<FolderOpen />}
          title={
            query.data.length === 0 ? 'Aún no hay proyectos' : 'No hay proyectos con estos filtros'
          }
          description={
            query.data.length === 0
              ? 'Los presupuestos aceptados aparecerán aquí automáticamente.'
              : 'Prueba otra búsqueda o consulta todos los proyectos.'
          }
        />
      ) : (
        <>
          <div className="space-y-3">
            {pager.pageItems.map((project) => (
              <ProjectCard key={project.id} tenantId={tenantId} project={project} />
            ))}
          </div>
          <TablePagination controller={pager} noun="proyectos" />
        </>
      )}
    </section>
  )
}
