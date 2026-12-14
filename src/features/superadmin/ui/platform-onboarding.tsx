import {
  Badge,
  PageHeader,
  PageHeaderDescription,
  PageHeaderHeading,
  PageHeaderTitle,
  PageStack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@doscientos/ui'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'

import { statusVariant, type SemanticStatus } from '@/shared/domain/status'

import { platformOnboardingQuery } from '../application/platform-onboarding'
import {
  companyFromOnboarding,
  onboardingSearch,
  platformPageSize,
  type PlatformSearch,
} from '../domain/platform-navigation'
import { onboardingStages, type OnboardingStage } from '../domain/platform-onboarding'
import { PlatformField, PlatformSelect } from './platform-form-field'
import {
  PlatformLoading,
  PlatformMessage,
  PlatformPagination,
  PlatformRecordLink,
  PlatformSearchForm,
  platformPanelClass,
  platformTextActionClass,
} from './platform-ui'

const statuses = {
  selection: { label: 'Pendiente de contratar', meaning: 'draft' },
  pending: { label: 'Pago en curso', meaning: 'pending' },
  billing_issue: { label: 'Pago por revisar', meaning: 'awaitingAction' },
  booking: { label: 'Por reservar', meaning: 'scheduled' },
  complete: { label: 'Alta completada', meaning: 'completed' },
  archived: { label: 'Archivada', meaning: 'archived' },
} satisfies Record<OnboardingStage, { label: string; meaning: SemanticStatus }>

const options = [
  { id: 'all', label: 'Todos los estados' },
  ...onboardingStages.map((id) => ({ id, label: statuses[id].label })),
]

const date = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeZone: 'Europe/Madrid' })
const appointment = new Intl.DateTimeFormat('es-ES', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Madrid',
})

export function PlatformOnboarding({ userId, search }: { userId: string; search: PlatformSearch }) {
  const navigate = useNavigate({ from: '/superadmin' })
  const q = search.q ?? ''
  const stage = search.alta
  const page = search.page ?? 1
  const offset = (page - 1) * platformPageSize
  const registrations = useQuery(platformOnboardingQuery(userId, q, stage, offset))
  const result = registrations.data

  function update(filters: PlatformSearch) {
    void navigate({ search: filters })
  }

  return (
    <PageStack>
      <PageHeader>
        <PageHeaderHeading>
          <PageHeaderTitle>Altas de empresas</PageHeaderTitle>
          <PageHeaderDescription>
            Consulta el estado y la cita de puesta en marcha de las empresas registradas desde la
            app.
          </PageHeaderDescription>
        </PageHeaderHeading>
      </PageHeader>
      <section aria-label="Filtros de altas" className="flex flex-wrap items-end gap-3">
        <PlatformSearchForm
          query={q}
          label="Buscar alta por empresa"
          placeholder="Nombre de la empresa"
          onSearch={(value) => update(onboardingSearch(value, stage))}
        />
        <PlatformField label="Estado del alta" className="w-full sm:w-48">
          {(control) => (
            <PlatformSelect
              {...control}
              value={stage ?? 'all'}
              options={options}
              onChange={(value) =>
                update(
                  onboardingSearch(
                    q,
                    onboardingStages.find((item) => item === value),
                  ),
                )
              }
            />
          )}
        </PlatformField>
        {q || stage ? (
          <Link to="/superadmin" search={onboardingSearch()} className={platformTextActionClass}>
            Limpiar filtros
          </Link>
        ) : null}
      </section>
      <section aria-label="Resultados de altas" className={platformPanelClass}>
        {registrations.isPending ? (
          <PlatformLoading>Cargando altas…</PlatformLoading>
        ) : registrations.isError || !result ? (
          <PlatformMessage
            title="No se pudieron cargar las altas."
            onRetry={() => void registrations.refetch()}
          />
        ) : (
          <>
            <output className="text-muted-foreground block px-3 py-2 text-xs tabular-nums">
              {result.total} {result.total === 1 ? 'alta' : 'altas'}
            </output>
            {result.rows.length ? (
              <Table aria-label="Altas de empresas" density="compact">
                <TableHeader>
                  <TableRow>
                    <TableHead>Empresa</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead>Fecha de alta</TableHead>
                    <TableHead>Puesta en marcha</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.rows.map((row) => {
                    const status = statuses[row.stage]
                    return (
                      <TableRow key={row.id}>
                        <TableCell>
                          <PlatformRecordLink search={companyFromOnboarding(search, row.id)}>
                            {row.name}
                          </PlatformRecordLink>
                        </TableCell>
                        <TableCell>
                          <Badge variant={statusVariant(status.meaning)}>{status.label}</Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <time dateTime={row.created_at}>
                            {date.format(new Date(row.created_at))}
                          </time>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {row.appointment_at ? (
                            <time dateTime={row.appointment_at}>
                              {appointment.format(new Date(row.appointment_at))}
                            </time>
                          ) : (
                            <span className="text-muted-foreground">Sin cita</span>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            ) : (
              <PlatformMessage
                title={
                  q || stage ? 'No hay altas con esos filtros.' : 'No hay altas en esta página.'
                }
              />
            )}
            <PlatformPagination
              page={page}
              count={result.rows.length}
              hasMore={offset + result.rows.length < result.total}
              onChange={(next) => update(onboardingSearch(q, stage, next))}
            />
          </>
        )}
      </section>
    </PageStack>
  )
}
