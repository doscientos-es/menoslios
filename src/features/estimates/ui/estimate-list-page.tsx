import {
  Button,
  ConfirmDialog,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
  toast,
} from '@doscientos/ui'
import { DotsThree, Eye, Plus, Trash } from '@phosphor-icons/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { can, useSession } from '@/features/auth'
import { ClientFormDialog } from '@/features/clients/ui/client-form-dialog'
import { estimateTotalCents } from '@/shared/domain/estimate'
import type { EstimateFormat } from '@/shared/domain/estimate-document'
import { estimateRemovalError } from '@/shared/domain/estimate-removal'
import { formLimits } from '@/shared/domain/form-limits'
import { formatEuros } from '@/shared/domain/money'
import type { Estimate, EstimateStatus } from '@/shared/domain/types'
import { calendarDate, todayInMadrid } from '@/shared/lib/date-range'
import { useTenantData } from '@/shared/store/store'
import { ContentError } from '@/shared/ui/content-states'
import { fieldIcons } from '@/shared/ui/field-icons'
import { FilterDisclosure } from '@/shared/ui/filter-disclosure'
import { SelectField, TextField } from '@/shared/ui/form'
import { FormDrawer } from '@/shared/ui/form-drawer'
import { NavigableTableRow } from '@/shared/ui/navigable-table-row'
import { EmptyPanel } from '@/shared/ui/page-states'
import { StatusBadge, statusLabels } from '@/shared/ui/status-badge'
import { TableColumnsCells, TableColumnsHeader, useTableColumns } from '@/shared/ui/table-columns'
import { TableTotalsFooter, TableTotalsLine } from '@/shared/ui/table-totals-footer'
import { TablePagination, useServerPagination } from '@/shared/ui/use-pagination'
import { WorklistFilters } from '@/shared/ui/worklist-filters'
import { WorkspacePageHeading } from '@/shared/ui/workspace-page-chrome'

import { deleteEstimate } from '../application/estimate-actions'
import {
  countEstimates,
  listEstimates,
  loadFilteredEstimateTotal,
} from '../application/estimate-list-actions'
import { listEstimateIdsWithPendingChange } from '../application/estimate-publication-actions'
import {
  type EstimateFollowUp,
  estimateNextAction,
  estimateNextActionLabels,
  hasEstimateValidity,
  matchesEstimateFollowUp,
} from '../domain/estimate-follow-up'
import type { EstimatePurpose } from '../domain/new-estimate'
import { EstimateFormatPicker } from './estimate-format-picker'
import { EstimateRowsLoading } from './estimate-loading'

const estimateColumns = [
  { id: 'number', label: 'Nº' },
  { id: 'title', label: 'Obra', required: true },
  { id: 'client', label: 'Cliente' },
  { id: 'purpose', label: 'Tipo' },
  { id: 'status', label: 'Estado' },
  { id: 'total', label: 'Total', headClassName: 'text-right' },
] as const

const validityDate = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

function EstimateValidity({
  estimate,
  today,
  pendingChange,
}: {
  estimate: Estimate
  today: string
  pendingChange: boolean
}) {
  if (estimate.status !== 'sent') return null
  const isPast = matchesEstimateFollowUp(estimate, 'fecha-pasada', today)
  const next = estimateNextAction(estimate, today, pendingChange)
  return (
    <>
      <span
        className={
          isPast ? 'text-destructive block text-xs' : 'text-muted-foreground block text-xs'
        }
      >
        {hasEstimateValidity(estimate.validUntil)
          ? `${isPast ? 'Vigencia hasta el' : 'Válido hasta el'} ${validityDate.format(calendarDate(estimate.validUntil))}`
          : 'Sin fecha de vigencia'}
      </span>
      {next ? (
        <span
          className={
            next === 'responder-cambio'
              ? 'block text-xs font-medium'
              : 'text-muted-foreground block text-xs'
          }
        >
          Siguiente: {estimateNextActionLabels[next]}
        </span>
      ) : null}
    </>
  )
}

function EstimateActions({
  estimate,
  canDelete,
  onOpen,
  onDelete,
}: {
  estimate: Estimate
  canDelete: boolean
  onOpen: () => void
  onDelete: () => void
}) {
  if (!canDelete || estimate.status !== 'draft') return null

  return (
    <DropdownMenuTrigger>
      <IconButton
        label={`Acciones de presupuesto ${estimate.number}`}
        variant="ghost"
        className="max-md:min-h-11 max-md:min-w-11"
      >
        <DotsThree weight="bold" aria-hidden="true" className="size-5" />
      </IconButton>
      <DropdownMenuContent placement="bottom end" aria-label={`Presupuesto ${estimate.number}`}>
        <DropdownMenuItem aria-label={`Abrir presupuesto ${estimate.number}`} onAction={onOpen}>
          <Eye aria-hidden="true" className="size-4" />
          Abrir
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          aria-label={`Eliminar presupuesto ${estimate.number}`}
          variant="destructive"
          onAction={onDelete}
        >
          <Trash aria-hidden="true" className="size-4" />
          Eliminar borrador
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuTrigger>
  )
}

export function EstimateListPage() {
  const { tenant, clients, invoices } = useTenantData()
  const session = useSession()
  const activeClients = clients.filter((client) => !client.archivedAt)
  const navigate = useNavigate()
  const search = useSearch({ from: '/presupuestos/' })
  const followUp = search.seguimiento ?? 'todos'
  const today = todayInMadrid()
  const selectedStatus: 'all' | EstimateStatus = search.estado ?? 'all'
  const status = followUp === 'todos' ? selectedStatus : 'all'
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [newClientId, setNewClientId] = useState('')
  const [newTitle, setNewTitle] = useState('')
  const [creatingClient, setCreatingClient] = useState(false)
  const [toDelete, setToDelete] = useState<Estimate | null>(null)
  const [newFormat, setNewFormat] = useState<EstimateFormat>('sections')
  const purpose: 'all' | EstimatePurpose = search.tipo ?? 'all'
  function setFilters(next: { estado?: 'all' | EstimateStatus; tipo?: 'all' | EstimatePurpose }) {
    const estado = next.estado ?? selectedStatus
    const tipo = next.tipo ?? purpose
    void navigate({
      to: '/presupuestos',
      search: {
        ...(search.seguimiento ? { seguimiento: search.seguimiento } : {}),
        ...(estado !== 'all' ? { estado } : {}),
        ...(tipo !== 'all' ? { tipo } : {}),
      },
      replace: true,
    })
  }
  const setStatus = (estado: 'all' | EstimateStatus) => setFilters({ estado })
  const setPurpose = (tipo: 'all' | EstimatePurpose) => setFilters({ tipo })
  const queryClient = useQueryClient()
  const filterKey = `${followUp}|${status}|${purpose}|${query.trim().toLocaleLowerCase('es')}`
  const pager = useServerPagination(filterKey)
  const estimateQuery = useQuery({
    queryKey: ['estimates', tenant.id, filterKey, pager.page, pager.pageSize],
    queryFn: () =>
      listEstimates(tenant.id, {
        page: pager.page - 1,
        pageSize: pager.pageSize,
        status,
        purpose,
        followUp,
        today,
        query,
      }),
  })
  const allCountQuery = useQuery({
    queryKey: ['estimates', tenant.id, 'count-all'],
    queryFn: () => countEstimates(tenant.id, {}),
  })
  const totalQuery = useQuery({
    queryKey: ['estimates', tenant.id, 'filtered-total', filterKey],
    enabled: (estimateQuery.data?.count ?? 0) > 0,
    queryFn: () =>
      loadFilteredEstimateTotal(tenant.id, {
        status,
        purpose,
        followUp,
        today,
        query,
      }),
  })
  const totalValue = totalQuery.isError
    ? 'No se pudo calcular el total'
    : totalQuery.data === undefined
      ? 'Calculando total…'
      : formatEuros(totalQuery.data)
  const pendingCountQuery = useQuery({
    queryKey: ['estimates', tenant.id, 'count-follow-up', 'sin-respuesta'],
    queryFn: () =>
      countEstimates(tenant.id, {
        followUp: 'sin-respuesta',
        today,
      }),
  })
  const pastCountQuery = useQuery({
    queryKey: ['estimates', tenant.id, 'count-follow-up', 'fecha-pasada', today],
    queryFn: () =>
      countEstimates(tenant.id, {
        followUp: 'fecha-pasada',
        today,
      }),
  })
  const changeQuery = useQuery({
    queryKey: ['estimates', tenant.id, 'pending-changes'],
    queryFn: () => listEstimateIdsWithPendingChange(tenant.id),
  })
  const withChange = new Set(changeQuery.data ?? [])
  const setPageTotal = pager.setTotal
  useEffect(() => {
    if (estimateQuery.data) setPageTotal(estimateQuery.data.count)
  }, [estimateQuery.data, setPageTotal])
  const estimates = estimateQuery.data?.items ?? []
  const totalEstimates = allCountQuery.data ?? 0
  const pending = pendingCountQuery.data ?? 0
  const past = pastCountQuery.data ?? 0
  const visible = estimates
  const filteredEstimateCount = estimateQuery.data?.count ?? pager.total

  const columns = useTableColumns('presupuestos', estimateColumns)

  function selectFollowUp(next: EstimateFollowUp) {
    void navigate({
      to: '/presupuestos',
      search: next === 'todos' ? {} : { seguimiento: next },
    })
  }

  function canDeleteEstimate(estimate: Estimate) {
    return (
      can(session?.role, 'estimates:write') && !estimateRemovalError(estimate, undefined, invoices)
    )
  }

  function startNew() {
    // Never preselect a recipient: a wrong default client is the costlier mistake.
    setNewClientId('')
    setNewTitle('')
    setNewFormat('sections')
    setCreating(true)
  }

  function confirmNew() {
    if (!newClientId) return
    setCreating(false)
    void navigate({
      to: '/presupuestos/nuevo',
      search: {
        clientId: newClientId,
        title: newTitle,
        format: newFormat,
        purpose: newFormat === 'table' ? 'work' : 'contract',
      },
    })
  }

  return (
    <div className="min-w-0 space-y-4 md:space-y-8">
      <WorkspacePageHeading
        title="Presupuestos"
        actions={
          <Button aria-label="Nuevo presupuesto" className="max-md:min-h-11" onPress={startNew}>
            <Plus aria-hidden="true" className="size-4" />
            <span>
              Nuevo<span className="max-sm:sr-only"> presupuesto</span>
            </span>
          </Button>
        }
      />

      {totalEstimates > 0 ? (
        <WorklistFilters<EstimateFollowUp>
          label="Seguimiento de presupuestos"
          selected={followUp}
          onSelect={selectFollowUp}
          options={[
            { value: 'todos', label: 'Todos', detail: String(totalEstimates) },
            { value: 'sin-respuesta', label: 'Sin respuesta', detail: String(pending) },
            { value: 'fecha-pasada', label: 'Vigencia pasada', detail: String(past) },
          ]}
        />
      ) : null}

      <div className="flex min-w-0 flex-wrap items-center gap-2 md:gap-3">
        <Input
          type="search"
          aria-label="Buscar presupuestos"
          maxLength={formLimits.searchQuery}
          placeholder="Buscar por número, obra o cliente…"
          className="w-full min-w-0 md:max-w-sm md:flex-1"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className="hidden items-center gap-2 md:flex">
          {followUp === 'todos' ? (
            <SelectField
              label="Filtrar por estado"
              hideLabel
              className="min-w-0 md:w-52"
              value={status}
              options={[
                { value: 'all', label: 'Todos los estados' },
                ...Object.entries(statusLabels).map(([value, label]) => ({ value, label })),
              ]}
              onChange={(v) => setStatus(v as 'all' | EstimateStatus)}
            />
          ) : null}
          <SelectField
            label="Filtrar por tipo"
            hideLabel
            className="min-w-0 md:w-52"
            value={purpose}
            options={[
              { value: 'all', label: 'Todos los tipos' },
              { value: 'work', label: 'Instalación' },
              { value: 'contract', label: 'Mantenimiento' },
            ]}
            onChange={(value) => setPurpose(value as 'all' | EstimatePurpose)}
          />
          {query || status !== 'all' || purpose !== 'all' ? (
            <Button
              variant="ghost"
              size="sm"
              className="max-md:min-h-11"
              onPress={() => {
                setQuery('')
                setFilters({ estado: 'all', tipo: 'all' })
              }}
            >
              Limpiar filtros
            </Button>
          ) : null}
        </div>
        <div className="md:hidden">
          <FilterDisclosure
            context="presupuestos"
            activeCount={Number(status !== 'all') + Number(purpose !== 'all')}
          >
            {followUp === 'todos' ? (
              <SelectField
                label="Filtrar por estado"
                className="w-full"
                value={status}
                options={[
                  { value: 'all', label: 'Todos los estados' },
                  ...Object.entries(statusLabels).map(([value, label]) => ({ value, label })),
                ]}
                onChange={(v) => setStatus(v as 'all' | EstimateStatus)}
              />
            ) : null}
            <SelectField
              label="Filtrar por tipo"
              className="w-full"
              value={purpose}
              options={[
                { value: 'all', label: 'Todos los tipos' },
                { value: 'work', label: 'Instalación' },
                { value: 'contract', label: 'Mantenimiento' },
              ]}
              onChange={(value) => setPurpose(value as 'all' | EstimatePurpose)}
            />
            {status !== 'all' || purpose !== 'all' ? (
              <Button
                variant="ghost"
                className="min-h-11"
                onPress={() => {
                  setFilters({ estado: 'all', tipo: 'all' })
                }}
              >
                Limpiar filtros
              </Button>
            ) : null}
          </FilterDisclosure>
        </div>
        {status !== 'all' || purpose !== 'all' ? (
          <p className="text-muted-foreground basis-full text-xs md:hidden">
            {status !== 'all' ? `Estado: ${statusLabels[status]}` : ''}
            {status !== 'all' && purpose !== 'all' ? ' · ' : ''}
            {purpose !== 'all'
              ? `Tipo: ${purpose === 'contract' ? 'Mantenimiento' : 'Instalación'}`
              : ''}
          </p>
        ) : null}
        {estimateQuery.data ? (
          <output aria-live="polite" className="text-muted-foreground ml-auto text-sm tabular-nums">
            {filteredEstimateCount} {filteredEstimateCount === 1 ? 'presupuesto' : 'presupuestos'}
          </output>
        ) : null}
      </div>

      {estimateQuery.isPending ? <EstimateRowsLoading /> : null}
      {estimateQuery.isError ? (
        <ContentError
          title="No se pudieron cargar los presupuestos"
          onRetry={() => estimateQuery.refetch()}
        />
      ) : null}
      {visible.length === 0 && !estimateQuery.isPending && !estimateQuery.isError ? (
        totalEstimates === 0 ? (
          <EmptyPanel
            icon={fieldIcons.file}
            title="Aún no hay presupuestos"
            description="Elige un cliente y añade las partidas de la propuesta."
          >
            <Button variant="outline" onPress={startNew}>
              Nuevo presupuesto
            </Button>
          </EmptyPanel>
        ) : followUp !== 'todos' && !query && status === 'all' && purpose === 'all' ? (
          <EmptyPanel
            icon={fieldIcons.file}
            title={
              followUp === 'fecha-pasada'
                ? 'Sin presupuestos con vigencia pasada'
                : 'Ningún presupuesto espera respuesta'
            }
          >
            <Button variant="outline" onPress={() => selectFollowUp('todos')}>
              Ver todos
            </Button>
          </EmptyPanel>
        ) : (
          <EmptyPanel
            icon={fieldIcons.search}
            title="Sin resultados"
            description="Prueba otro término o quita algún filtro."
          >
            <Button
              variant="outline"
              onPress={() => {
                setQuery('')
                setFilters({ estado: 'all', tipo: 'all' })
              }}
            >
              Limpiar filtros
            </Button>
          </EmptyPanel>
        )
      ) : visible.length > 0 ? (
        <>
          <ul className="space-y-2 md:hidden">
            {visible.map((estimate) => (
              <li
                key={estimate.id}
                className="border-border bg-card rounded-lg border shadow-(--ui-shadow-hairline)"
              >
                <Link
                  to="/presupuestos/$estimateId"
                  params={{ estimateId: estimate.id }}
                  className="focus-visible:ring-ring hover:bg-muted/50 active:bg-muted/60 block space-y-1 rounded-lg px-3 py-3 focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0 font-medium break-words">{estimate.title}</span>
                    <StatusBadge status={estimate.status} />
                  </span>
                  <span className="text-muted-foreground block text-sm leading-snug">
                    {estimate.number} ·{' '}
                    {clients.find((c) => c.id === estimate.clientId)?.name ?? 'Sin cliente'}
                    {' · '}
                    {estimate.conversionDestination === 'contract'
                      ? 'Mantenimiento'
                      : 'Instalación'}
                  </span>
                </Link>
                <div className="flex items-center justify-between gap-2 px-3 pb-2">
                  <div className="min-w-0">
                    <span className="font-semibold tabular-nums">
                      {formatEuros(estimateTotalCents(estimate))}
                    </span>
                    <EstimateValidity
                      estimate={estimate}
                      today={today}
                      pendingChange={withChange.has(estimate.id)}
                    />
                  </div>
                  <EstimateActions
                    estimate={estimate}
                    canDelete={canDeleteEstimate(estimate)}
                    onOpen={() =>
                      void navigate({
                        to: '/presupuestos/$estimateId',
                        params: { estimateId: estimate.id },
                      })
                    }
                    onDelete={() => setToDelete(estimate)}
                  />
                </div>
              </li>
            ))}
          </ul>
          <TableTotalsLine
            label="Total"
            totals={[{ columnId: 'total', value: totalValue }]}
            className="md:hidden"
          />
          <Table containerClassName="max-md:hidden">
            <TableHeader>
              <TableRow>
                <TableColumnsHeader columns={columns} tableName="presupuestos" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((estimate) => (
                <NavigableTableRow
                  key={estimate.id}
                  onOpen={() =>
                    void navigate({
                      to: '/presupuestos/$estimateId',
                      params: { estimateId: estimate.id },
                    })
                  }
                >
                  <TableColumnsCells
                    columns={columns}
                    cells={{
                      number: (
                        <TableCell className="text-muted-foreground">{estimate.number}</TableCell>
                      ),
                      title: (
                        <TableCell className="font-medium">
                          <Link
                            to="/presupuestos/$estimateId"
                            params={{ estimateId: estimate.id }}
                            className="focus-visible:ring-ring rounded-sm underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
                          >
                            {estimate.title}
                          </Link>
                        </TableCell>
                      ),
                      client: (
                        <TableCell>
                          {clients.find((c) => c.id === estimate.clientId)?.name ?? 'Sin cliente'}
                        </TableCell>
                      ),
                      purpose: (
                        <TableCell>
                          {estimate.conversionDestination === 'contract'
                            ? 'Mantenimiento'
                            : 'Instalación'}
                        </TableCell>
                      ),
                      status: (
                        <TableCell>
                          <StatusBadge status={estimate.status} />
                          <EstimateValidity
                            estimate={estimate}
                            today={today}
                            pendingChange={withChange.has(estimate.id)}
                          />
                        </TableCell>
                      ),
                      total: (
                        <TableCell className="text-right tabular-nums">
                          {formatEuros(estimateTotalCents(estimate))}
                        </TableCell>
                      ),
                    }}
                  />
                  <TableCell className="text-right whitespace-nowrap">
                    <EstimateActions
                      estimate={estimate}
                      canDelete={canDeleteEstimate(estimate)}
                      onOpen={() =>
                        void navigate({
                          to: '/presupuestos/$estimateId',
                          params: { estimateId: estimate.id },
                        })
                      }
                      onDelete={() => setToDelete(estimate)}
                    />
                  </TableCell>
                </NavigableTableRow>
              ))}
            </TableBody>
            <TableTotalsFooter
              columnIds={columns.visible.map((column) => column.id)}
              label="Total"
              totals={[{ columnId: 'total', value: totalValue }]}
            />
          </Table>
        </>
      ) : null}
      <TablePagination controller={pager} noun="presupuestos" />

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => {
          if (!open) setToDelete(null)
        }}
        title="¿Eliminar presupuesto?"
        description={
          toDelete
            ? `Se eliminará el borrador ${toDelete.number} «${toDelete.title}». Esta acción no se puede deshacer.`
            : null
        }
        confirmLabel="Eliminar"
        destructive
        onConfirm={() => {
          if (!toDelete || !can(session?.role, 'estimates:write')) return
          try {
            deleteEstimate(toDelete.id)
            void queryClient.invalidateQueries({ queryKey: ['estimates', tenant.id] })
            setToDelete(null)
          } catch (error) {
            toast.error('No se pudo eliminar el presupuesto', {
              description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
            })
          }
        }}
      />

      <FormDrawer
        open={creating && !creatingClient}
        onOpenChange={setCreating}
        title="Nuevo presupuesto"
        description="Elige primero para quién es y qué vas a vender. El tipo decide qué pasa al aceptarlo."
        submitLabel={
          newFormat === 'sections' ? 'Continuar con las secciones' : 'Continuar con las partidas'
        }
        submitDisabled={!newClientId}
        onSubmit={confirmNew}
      >
        {activeClients.length === 0 ? (
          <div className="border-border bg-muted/40 flex flex-col items-start gap-2 rounded-lg border border-dashed p-4">
            <p className="text-sm font-medium">Todavía no tienes ningún cliente</p>
            <p className="text-muted-foreground text-xs">
              Créalo ahora (solo hace falta el nombre) y se añadirá a este presupuesto.
            </p>
            <Button type="button" variant="outline" onPress={() => setCreatingClient(true)}>
              + Crear cliente
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            <SelectField
              label="Cliente"
              value={newClientId}
              placeholder="Selecciona un cliente"
              emptyMessage="No se encontraron clientes"
              searchable
              options={activeClients.map((client) => ({ value: client.id, label: client.name }))}
              onChange={setNewClientId}
            />
            <button
              type="button"
              className="text-primary self-start text-xs font-medium hover:underline"
              onClick={() => setCreatingClient(true)}
            >
              + Crear cliente nuevo
            </button>
          </div>
        )}
        <TextField
          label="Título del presupuesto"
          minLength={2}
          maxLength={formLimits.estimateTitle}
          placeholder="Ej. Limpieza de oficinas"
          icon={fieldIcons.file}
          value={newTitle}
          onChange={setNewTitle}
        />
        <EstimateFormatPicker value={newFormat} onChange={setNewFormat} />
      </FormDrawer>

      <ClientFormDialog
        open={creatingClient}
        onClose={() => setCreatingClient(false)}
        onSaved={setNewClientId}
      />
    </div>
  )
}
