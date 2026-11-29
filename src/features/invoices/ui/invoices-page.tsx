import {
  Badge,
  Button,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
  Tabs,
  TabsList,
  TabsTrigger,
  toast,
} from '@doscientos/ui'
import { DotsThree, DownloadSimple } from '@phosphor-icons/react'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useState } from 'react'

import { can, useSession } from '@/features/auth'
import { downloadTextFile } from '@/shared/domain/csv'
import { formLimits } from '@/shared/domain/form-limits'
import { fuzzySearch } from '@/shared/domain/fuzzy-search'
import { formatEuros } from '@/shared/domain/money'
import type { Invoice, InvoiceStatus } from '@/shared/domain/types'
import { todayInMadrid } from '@/shared/lib/date-range'
import { sendDocument } from '@/shared/lib/send-document'
import { refreshStore, useTenantData } from '@/shared/store/store'
import { fieldIcons } from '@/shared/ui/field-icons'
import { FilterDisclosure } from '@/shared/ui/filter-disclosure'
import { SelectField } from '@/shared/ui/form'
import { NavigableTableRow } from '@/shared/ui/navigable-table-row'
import { EmptyPanel } from '@/shared/ui/page-states'
import { TableColumnsCells, TableColumnsHeader, useTableColumns } from '@/shared/ui/table-columns'
import { TablePagination, usePagination } from '@/shared/ui/use-pagination'
import { WorklistFilters } from '@/shared/ui/worklist-filters'
import { WorkspacePageHeading, WorkspacePageTabs } from '@/shared/ui/workspace-page-chrome'

import { buildCollectionsWorklistCsv } from '../domain/collections-worklist-csv'
import {
  compareInvoiceDueDate,
  type InvoiceCollection,
  invoiceOutstandingCents,
  isCollectionOverdue,
  isCollectionPending,
  matchesInvoiceCollection,
} from '../domain/invoice-collection'
import {
  isReversedIssuePeriod,
  matchesInvoiceIssuePeriod,
  type IssuePeriod,
} from '../domain/invoice-issue-period'
import { InvoiceDrafts } from './invoice-drafts'
import { InvoiceIssuePeriodFields } from './invoice-issue-period-fields'
import { invoiceTabs, type InvoiceTab } from './invoices-tabs'
import { VisitBillingReviews } from './visit-billing-reviews'

const statusConfig: Record<
  InvoiceStatus,
  { label: string; variant: 'neutral' | 'info' | 'success' }
> = {
  issued: { label: 'Emitida', variant: 'neutral' },
  sent: { label: 'Enviada', variant: 'info' },
  paid: { label: 'Cobrada', variant: 'success' },
}

const invoiceColumns = [
  { id: 'number', label: 'Nº', required: true },
  { id: 'concept', label: 'Concepto' },
  { id: 'client', label: 'Cliente' },
  { id: 'origin', label: 'Origen' },
  { id: 'issued', label: 'Emitida' },
  { id: 'due', label: 'Vence' },
  { id: 'status', label: 'Estado' },
  { id: 'total', label: 'Total', headClassName: 'text-right' },
] as const

export function InvoicesPage() {
  const session = useSession()
  const columns = useTableColumns('facturas', invoiceColumns)
  const { invoices, clients, estimates } = useTenantData()
  const navigate = useNavigate()
  const search = useSearch({ from: '/facturas/' })
  const requestedTab = search.tab
  const query = search.q ?? ''
  const collection = search.cobro ?? 'todas'
  const tenantId = session?.role === 'admin' ? session.tenantId : undefined
  const canReviewBilling = Boolean(tenantId)
  const tab = canReviewBilling ? (requestedTab ?? 'emitidas') : 'emitidas'
  const [selectedStatus, setStatus] = useState<'all' | InvoiceStatus>('all')
  const status = collection === 'todas' ? selectedStatus : 'all'
  const [clientId, setClientId] = useState('all')
  const today = todayInMadrid()
  const clientName = (id: string) => clients.find((c) => c.id === id)?.name ?? 'Sin cliente'
  const estimateOf = (id: string | null) => (id ? estimates.find((e) => e.id === id) : undefined)
  const q = query.trim()
  const { desde, hasta } = search
  const issuePeriod: IssuePeriod = {
    ...(desde ? { desde } : {}),
    ...(hasta ? { hasta } : {}),
  }
  const hasIssuePeriod = Boolean(desde || hasta)
  const reversedIssuePeriod = isReversedIssuePeriod(issuePeriod)
  const visible = invoices.filter(
    (i) =>
      matchesInvoiceCollection(i, collection, today) &&
      matchesInvoiceIssuePeriod(i.issuedAt, issuePeriod) &&
      (collection !== 'todas' || status === 'all' || i.status === status) &&
      (clientId === 'all' || i.clientId === clientId) &&
      fuzzySearch(
        q,
        i.number,
        i.concept,
        clientName(i.clientId),
        estimateOf(i.estimateId)?.number ?? '',
        i.snapshot?.workTitle ?? '',
        i.snapshot?.contractTitle ?? '',
      ),
  )
  if (collection !== 'todas') visible.sort(compareInvoiceDueDate)
  const pager = usePagination(visible, `${collection}|${status}|${clientId}|${q}|${desde}|${hasta}`)
  const visibleTotal = visible.reduce((sum, invoice) => sum + rowAmount(invoice), 0)
  const pendingCents = invoices
    .filter(isCollectionPending)
    .reduce((sum, i) => sum + invoiceOutstandingCents(i), 0)
  const overdueCents = invoices
    .filter((i) => isCollectionOverdue(i, today))
    .reduce((sum, i) => sum + invoiceOutstandingCents(i), 0)
  const filtered = status !== 'all' || clientId !== 'all' || q !== '' || hasIssuePeriod

  function rowAmount(invoice: Invoice) {
    return collection === 'todas' ? invoice.totalCents : invoiceOutstandingCents(invoice)
  }

  function setIssuePeriod(next: IssuePeriod) {
    void navigate({
      to: '/facturas',
      search: {
        ...(query ? { q: query } : {}),
        ...(search.cobro ? { cobro: search.cobro } : {}),
        ...next,
      },
      replace: true,
    })
  }

  function selectCollection(next: InvoiceCollection) {
    setStatus('all')
    void navigate({
      to: '/facturas',
      search: {
        ...issuePeriod,
        ...(query ? { q: query } : {}),
        ...(next === 'todas' ? {} : { cobro: next }),
      },
    })
  }

  function clearFilters() {
    setStatus('all')
    setClientId('all')
    void navigate({
      to: '/facturas',
      search: search.cobro ? { cobro: search.cobro } : {},
      replace: true,
    })
  }

  function setQuery(value: string) {
    void navigate({
      to: '/facturas',
      search: {
        ...issuePeriod,
        ...(tab === 'emitidas' ? {} : { tab }),
        ...(value ? { q: value } : {}),
        ...(search.cobro ? { cobro: search.cobro } : {}),
      },
      replace: true,
    })
  }

  function selectTab(nextTab: InvoiceTab) {
    void navigate({
      to: '/facturas',
      search: {
        ...issuePeriod,
        ...(nextTab === 'emitidas' ? {} : { tab: nextTab }),
        ...(query ? { q: query } : {}),
        ...(search.cobro ? { cobro: search.cobro } : {}),
      },
    })
  }

  function exportWorklist() {
    if (!visible.length || !can(session?.role, 'invoices:read')) return
    try {
      downloadTextFile(
        `menoslios-cobros-${collection}-${today}.csv`,
        buildCollectionsWorklistCsv(visible, clientName),
      )
    } catch {
      toast.error('No se pudo preparar el CSV', { description: 'Vuelve a intentarlo.' })
    }
  }

  function openInvoice(invoiceId: string) {
    void navigate({ to: '/facturas/$invoiceId', params: { invoiceId } })
  }

  /** Opens the invoice and the browser's print dialog, where "Guardar como PDF" downloads it. */
  function downloadInvoice(invoiceId: string) {
    void navigate({ to: '/facturas/$invoiceId', params: { invoiceId } }).then(() =>
      setTimeout(() => window.print(), 150),
    )
  }

  function actions(invoice: Invoice) {
    return (
      <div className="flex items-center justify-end gap-1.5">
        <Button
          size="sm"
          className="max-md:min-h-11"
          isDisabled={!isCollectionPending(invoice)}
          onPress={() => openInvoice(invoice.id)}
        >
          {isCollectionPending(invoice)
            ? 'Registrar cobro'
            : invoice.status === 'paid'
              ? 'Cobrada'
              : 'Sin saldo'}
        </Button>
        <DropdownMenuTrigger>
          <Button
            size="sm"
            variant="outline"
            className="max-md:min-h-11 max-md:min-w-11"
            aria-label={`Más acciones de ${invoice.number}`}
          >
            <DotsThree weight="bold" className="size-4" />
          </Button>
          <DropdownMenuContent placement="bottom end">
            <DropdownMenuItem onAction={() => openInvoice(invoice.id)}>
              Ver factura
            </DropdownMenuItem>
            <DropdownMenuItem onAction={() => downloadInvoice(invoice.id)}>
              Descargar PDF
            </DropdownMenuItem>
            <DropdownMenuItem onAction={() => void send(invoice)}>
              Enviar por email
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuTrigger>
      </div>
    )
  }

  function dueLabel(invoice: Invoice) {
    const overdue = isCollectionOverdue(invoice, today)
    return (
      <span className={overdue ? 'text-destructive font-medium' : 'text-muted-foreground'}>
        {invoice.dueDate}
        {overdue ? ' · vencida' : ''}
      </span>
    )
  }

  async function send(invoice: Invoice) {
    const client = clients.find((c) => c.id === invoice.clientId)
    if (!client?.email) {
      toast.error('No se envió', {
        description: 'El cliente no tiene email. Añádelo en Clientes y vuelve a enviar.',
      })
      return
    }
    const sent = await sendDocument('invoice', invoice.id)
    if (sent) await refreshStore()
  }

  return (
    <div className="min-w-0 space-y-5">
      <WorkspacePageHeading title="Facturas" />

      <WorkspacePageTabs>
        <Tabs selectedKey={tab} onSelectionChange={(key) => selectTab(key as InvoiceTab)}>
          <TabsList aria-label="Secciones de facturación">
            {(canReviewBilling ? invoiceTabs : ['emitidas']).map((id) => (
              <TabsTrigger key={id} id={id}>
                {id === 'emitidas'
                  ? 'Emitidas'
                  : id === 'borradores'
                    ? 'Borradores'
                    : 'Visitas pendientes'}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </WorkspacePageTabs>

      {tab === 'emitidas' ? (
        <section className="space-y-4" aria-label="Facturas emitidas">
          <WorklistFilters<InvoiceCollection>
            label="Seguimiento de cobros"
            selected={collection}
            onSelect={selectCollection}
            options={[
              { value: 'todas', label: 'Todas', detail: String(invoices.length) },
              { value: 'pendientes', label: 'Por cobrar', detail: formatEuros(pendingCents) },
              { value: 'vencidas', label: 'Vencidas', detail: formatEuros(overdueCents) },
            ]}
          />

          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="search"
              maxLength={formLimits.searchQuery}
              aria-label="Buscar facturas"
              className="w-full min-w-0 sm:w-72"
              placeholder="Buscar por nº, concepto, cliente…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {collection === 'todas' ? (
              <SelectField
                label="Filtrar por estado"
                hideLabel
                className="min-w-0 sm:w-44"
                value={status}
                options={[
                  { value: 'all', label: 'Todos los estados' },
                  ...Object.entries(statusConfig).map(([value, c]) => ({ value, label: c.label })),
                ]}
                onChange={(v) => setStatus(v as 'all' | InvoiceStatus)}
              />
            ) : null}
            <FilterDisclosure
              context="facturas"
              activeCount={Number(clientId !== 'all') + Number(hasIssuePeriod)}
            >
              <SelectField
                label="Filtrar por cliente"
                className="w-48 max-w-full"
                value={clientId}
                options={[
                  { value: 'all', label: 'Todos los clientes' },
                  ...clients.map((c) => ({ value: c.id, label: c.name })),
                ]}
                onChange={setClientId}
              />
              <InvoiceIssuePeriodFields
                period={issuePeriod}
                dates={invoices.map((invoice) => invoice.issuedAt)}
                today={today}
                onChange={setIssuePeriod}
              />
            </FilterDisclosure>
            {filtered ? (
              <Button variant="ghost" size="sm" onPress={clearFilters}>
                Limpiar filtros
              </Button>
            ) : null}
            <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2 sm:ml-auto sm:flex-none">
              <output className="text-muted-foreground text-sm tabular-nums">
                {visible.length} {visible.length === 1 ? 'factura' : 'facturas'} ·{' '}
                {collection === 'todas' ? 'Total' : 'Saldo pendiente'}: {formatEuros(visibleTotal)}
              </output>
              {can(session?.role, 'invoices:read') ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="max-md:min-h-11"
                  isDisabled={!visible.length}
                  aria-label="Exportar facturas filtradas a CSV"
                  onPress={exportWorklist}
                >
                  <DownloadSimple aria-hidden="true" className="size-4" />
                  CSV
                </Button>
              ) : null}
            </div>
          </div>

          {hasIssuePeriod && !reversedIssuePeriod ? (
            <p className="text-muted-foreground text-sm">
              {'Emisión: '}
              {desde && hasta
                ? `del ${desde} al ${hasta}`
                : desde
                  ? `desde ${desde}`
                  : `hasta ${hasta}`}
            </p>
          ) : null}
          {reversedIssuePeriod ? (
            <p role="alert" className="text-destructive text-sm">
              La fecha de emisión desde no puede ser posterior a la fecha hasta.
            </p>
          ) : visible.length === 0 ? (
            <EmptyPanel
              icon={invoices.length === 0 ? fieldIcons.file : fieldIcons.search}
              title={
                invoices.length === 0
                  ? 'Aún no has hecho ninguna factura'
                  : !filtered && collection === 'vencidas'
                    ? 'No hay facturas vencidas'
                    : !filtered && collection === 'pendientes'
                      ? 'No hay facturas por cobrar'
                      : 'Ninguna factura coincide'
              }
              description={
                invoices.length === 0
                  ? 'Las facturas se preparan como borradores desde un presupuesto aceptado y se emiten tras revisarlas.'
                  : !filtered && collection !== 'todas'
                    ? 'Este seguimiento solo muestra facturas con saldo pendiente.'
                    : 'Prueba con otra búsqueda o quita los filtros.'
              }
            >
              {invoices.length === 0 ? (
                <Link
                  to="/presupuestos"
                  className="bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-8 items-center rounded-md px-3 text-sm font-medium"
                >
                  Ir a mis presupuestos
                </Link>
              ) : !filtered && collection !== 'todas' ? (
                <Button variant="outline" onPress={() => selectCollection('todas')}>
                  Ver todas
                </Button>
              ) : (
                <Button variant="outline" onPress={clearFilters}>
                  Limpiar filtros
                </Button>
              )}
            </EmptyPanel>
          ) : (
            <>
              <ul className="space-y-2 xl:hidden">
                {pager.pageItems.map((invoice) => {
                  const { label, variant } = statusConfig[invoice.status]
                  return (
                    <li
                      key={invoice.id}
                      className="border-border bg-card space-y-2 rounded-lg border p-3 md:flex md:items-center md:gap-4 md:space-y-0 md:px-4 md:py-3"
                    >
                      <div className="flex items-start justify-between gap-3 md:min-w-0 md:flex-1">
                        <div className="min-w-0">
                          <p className="text-muted-foreground text-xs">{invoice.number}</p>
                          {invoice.issuedAt ? (
                            <p className="text-muted-foreground text-xs">
                              Emitida: <time dateTime={invoice.issuedAt}>{invoice.issuedAt}</time>
                            </p>
                          ) : null}
                          <Link
                            to="/facturas/$invoiceId"
                            params={{ invoiceId: invoice.id }}
                            className="block text-sm leading-snug font-medium break-words underline-offset-4 hover:underline"
                          >
                            {invoice.concept}
                          </Link>
                        </div>
                        <Badge variant={variant}>{label}</Badge>
                      </div>
                      <div className="md:shrink-0">
                        <p className="text-sm font-medium whitespace-nowrap tabular-nums">
                          {formatEuros(rowAmount(invoice))}
                        </p>
                        {collection !== 'todas' ? (
                          <p className="text-muted-foreground text-xs">Pendiente</p>
                        ) : null}
                      </div>
                      <p className="text-xs md:w-48 md:shrink-0">
                        <Link
                          to="/clientes/$clientId"
                          params={{ clientId: invoice.clientId }}
                          className="underline-offset-4 hover:underline"
                        >
                          {clientName(invoice.clientId)}
                        </Link>
                        {' · '}
                        {invoice.estimateId ? (
                          <Link
                            to="/presupuestos/$estimateId"
                            params={{ estimateId: invoice.estimateId }}
                            className="underline-offset-4 hover:underline"
                          >
                            Presupuesto {estimateOf(invoice.estimateId)?.number ?? ''}
                          </Link>
                        ) : invoice.contractPeriodId ? (
                          <span>Contrato · {invoice.snapshot?.contractTitle ?? 'Periodo'}</span>
                        ) : (
                          <span>Extra · {invoice.snapshot?.workTitle ?? 'Trabajo'}</span>
                        )}
                        {' · Vence '}
                        {dueLabel(invoice)}
                      </p>
                      <div className="md:shrink-0">{actions(invoice)}</div>
                    </li>
                  )
                })}
              </ul>
              <Table containerClassName="max-xl:hidden">
                <TableHeader>
                  <TableRow>
                    <TableColumnsHeader columns={columns} tableName="facturas" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pager.pageItems.map((invoice) => {
                    const { label, variant } = statusConfig[invoice.status]
                    return (
                      <NavigableTableRow key={invoice.id} onOpen={() => openInvoice(invoice.id)}>
                        <TableColumnsCells
                          columns={columns}
                          cells={{
                            number: (
                              <TableCell className="whitespace-nowrap">
                                <Link
                                  to="/facturas/$invoiceId"
                                  params={{ invoiceId: invoice.id }}
                                  className="text-muted-foreground underline-offset-4 hover:underline"
                                >
                                  {invoice.number}
                                </Link>
                              </TableCell>
                            ),
                            concept: (
                              <TableCell className="max-w-64 truncate font-medium">
                                <Link
                                  to="/facturas/$invoiceId"
                                  params={{ invoiceId: invoice.id }}
                                  className="underline-offset-4 hover:underline"
                                >
                                  {invoice.concept}
                                </Link>
                              </TableCell>
                            ),
                            client: (
                              <TableCell>
                                <Link
                                  to="/clientes/$clientId"
                                  params={{ clientId: invoice.clientId }}
                                  className="underline-offset-4 hover:underline"
                                >
                                  {clientName(invoice.clientId)}
                                </Link>
                              </TableCell>
                            ),
                            origin: (
                              <TableCell className="whitespace-nowrap">
                                {invoice.estimateId ? (
                                  <Link
                                    to="/presupuestos/$estimateId"
                                    params={{ estimateId: invoice.estimateId }}
                                    className="underline-offset-4 hover:underline"
                                  >
                                    {estimateOf(invoice.estimateId)?.number ?? 'Ver'}
                                  </Link>
                                ) : invoice.contractPeriodId ? (
                                  <span>
                                    Contrato · {invoice.snapshot?.contractTitle ?? 'Periodo'}
                                  </span>
                                ) : (
                                  <span>Extra · {invoice.snapshot?.workTitle ?? 'Trabajo'}</span>
                                )}
                              </TableCell>
                            ),
                            issued: (
                              <TableCell className="whitespace-nowrap">
                                <time dateTime={invoice.issuedAt}>{invoice.issuedAt}</time>
                              </TableCell>
                            ),
                            due: (
                              <TableCell className="whitespace-nowrap">
                                {dueLabel(invoice)}
                              </TableCell>
                            ),
                            status: (
                              <TableCell>
                                <Badge variant={variant}>{label}</Badge>
                              </TableCell>
                            ),
                            total: (
                              <TableCell className="text-right font-medium tabular-nums">
                                {formatEuros(rowAmount(invoice))}
                                {collection !== 'todas' ? (
                                  <span className="text-muted-foreground block text-xs font-normal">
                                    Pendiente
                                  </span>
                                ) : null}
                              </TableCell>
                            ),
                          }}
                        />
                        <TableCell>{actions(invoice)}</TableCell>
                      </NavigableTableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </>
          )}
          <TablePagination controller={pager} noun="facturas" />
        </section>
      ) : null}

      {tenantId && tab === 'borradores' ? <InvoiceDrafts tenantId={tenantId} /> : null}
      {tenantId && tab === 'visitas' ? <VisitBillingReviews tenantId={tenantId} /> : null}
    </div>
  )
}
