import { Button, Input } from '@doscientos/ui'
import {
  DownloadSimple,
  MagnifyingGlass,
  Plus,
  Receipt,
  SlidersHorizontal,
  Users,
} from '@phosphor-icons/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState } from 'react'

import { formatEuros } from '@/shared/domain/money'
import { todayInMadrid } from '@/shared/lib/date-range'
import { useTenantData } from '@/shared/store/store'
import { SelectField } from '@/shared/ui/form'

import {
  getSupplierInvoice,
  listSupplierInvoices,
  supplierDueSummary,
  supplierFiscalIndicators,
  type SupplierInvoiceListItem,
} from '../application/supplier-invoice-actions'
import { exportSupplierInvoices } from '../application/supplier-invoice-export'
import { SupplierDueAlerts } from './supplier-due-alerts'
import { SupplierExportHistory } from './supplier-export-history'
import { SupplierFiscalDirectory } from './supplier-fiscal-directory'
import { SupplierInvoiceDetail } from './supplier-invoice-detail'
import { SupplierInvoiceForm } from './supplier-invoice-form'

export function SupplierInvoicesPage({
  tenantId,
  newInvoice,
  projectId,
  onClearCreation,
}: {
  tenantId: string
  newInvoice: boolean
  projectId: string
  onClearCreation: () => void
}) {
  const { estimates } = useTenantData()
  const [panel, setPanel] = useState<'filters' | 'export' | null>(null)
  const panelId = useId()
  const [projectFilter, setProjectFilter] = useState('')
  const [exportState, setExportState] = useState('all')
  const [editing, setEditing] = useState<SupplierInvoiceListItem | 'new' | null>(null)
  const [viewing, setViewing] = useState<SupplierInvoiceListItem | null>(null)
  const [page, setPage] = useState(0)
  const client = useQueryClient()
  const [archive, setArchive] = useState(false)
  const [endMonth, setEndMonth] = useState('')
  const endMonthId = useId()
  const [directory, setDirectory] = useState(false)
  const [supplierId, setSupplierId] = useState('')
  const [status, setStatus] = useState('all')
  const [search, setSearch] = useState('')
  const [month, setMonth] = useState('')
  const [horizon, setHorizon] = useState('30')
  const searchId = useId()
  const monthId = useId()
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')
  const exportLock = useRef(false)
  const exportAttempt = useRef({ period: '', id: '' })
  const filterCount = [
    status !== 'all',
    projectFilter,
    exportState !== 'all',
    supplierId,
    month,
  ].filter(Boolean).length
  function resetFilters() {
    setStatus('all')
    setProjectFilter('')
    setExportState('all')
    setSupplierId('')
    setMonth('')
    setEndMonth('')
    setSearch('')
    setPage(0)
  }
  const list = useQuery({
    queryKey: [
      'supplier-invoices',
      tenantId,
      'list',
      page,
      search,
      month,
      supplierId,
      status,
      projectFilter,
      exportState,
    ],
    queryFn: () =>
      listSupplierInvoices(
        tenantId,
        page,
        search.trim(),
        month,
        supplierId,
        status,
        projectFilter,
        exportState,
      ),
    enabled: !newInvoice && !editing && !viewing,
  })
  const today = todayInMadrid()
  const summary = useQuery({
    queryKey: ['supplier-invoices', tenantId, 'summary', today, horizon],
    queryFn: () => supplierDueSummary(tenantId, today, Number(horizon)),
    enabled: !newInvoice && !editing && !viewing,
  })
  const indicators = useQuery({
    queryKey: ['supplier-invoices', tenantId, 'indicators', month || today.slice(0, 7)],
    queryFn: () => supplierFiscalIndicators(tenantId, month || today.slice(0, 7)),
    enabled: !newInvoice && !editing && !viewing && !archive && !directory,
  })
  if (archive)
    return <SupplierExportHistory tenantId={tenantId} onClose={() => setArchive(false)} />
  if (directory)
    return (
      <SupplierFiscalDirectory
        tenantId={tenantId}
        onClose={() => setDirectory(false)}
        onInvoices={(id) => {
          setSupplierId(id)
          setPage(0)
          setDirectory(false)
        }}
      />
    )
  const form = newInvoice ? 'new' : editing
  if (form)
    return (
      <SupplierInvoiceForm
        key={form === 'new' ? 'new:' + projectId : form.id}
        tenantId={tenantId}
        invoice={form === 'new' ? null : form}
        projectId={projectId}
        onClose={() => {
          setEditing(null)
          if (newInvoice) onClearCreation()
        }}
      />
    )
  if (viewing)
    return (
      <SupplierInvoiceDetail
        key={viewing.id}
        tenantId={tenantId}
        invoice={viewing}
        onClose={() => setViewing(null)}
      />
    )
  return (
    <div className="supplier-inbox space-y-4">
      <section className="space-y-3 border-b pb-3" aria-label="Resumen de facturas recibidas">
        {summary.data ? (
          <dl className="grid gap-2 sm:grid-cols-3 sm:divide-x">
            {[
              { label: 'Pendiente de pago', amount: summary.data.pending },
              { label: 'Vencido', amount: summary.data.overdue },
              { label: 'Vence en ' + horizon + ' días', amount: summary.data.upcoming },
            ].map((stat) => (
              <div
                key={stat.label}
                className="flex min-w-0 items-center justify-between gap-2 sm:block sm:px-5 sm:first:pl-0"
              >
                <dt className="text-muted-foreground text-sm">{stat.label}</dt>
                <dd className="text-base font-semibold tracking-tight wrap-anywhere tabular-nums sm:mt-1 sm:text-2xl">
                  {formatEuros(stat.amount)}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
        {indicators.data ? (
          <div className="text-muted-foreground flex flex-wrap gap-x-5 gap-y-1 text-sm tabular-nums">
            <p>IVA deducible registrado · {formatEuros(indicators.data.deductible)}</p>
            <p>Documentos por revisar · {indicators.data.review}</p>
          </div>
        ) : null}

        <div className="supplier-shortcuts flex flex-wrap items-start justify-between gap-x-4">
          <SupplierDueAlerts
            tenantId={tenantId}
            onInvoice={(id) =>
              void getSupplierInvoice(tenantId, id)
                .then(setViewing)
                .catch((cause: unknown) =>
                  setError(cause instanceof Error ? cause.message : 'No se pudo abrir la factura.'),
                )
            }
          />
          {summary.isError ? (
            <Button variant="outline" onPress={() => void summary.refetch()}>
              Reintentar carga del resumen
            </Button>
          ) : null}

          <Button variant="ghost" onPress={() => setDirectory(true)}>
            <Users aria-hidden="true" size={16} /> Fichas de proveedores
          </Button>
        </div>
      </section>
      <div className="flex flex-wrap items-center gap-2">
        <label
          className="relative min-w-0 basis-full text-sm sm:mr-auto sm:max-w-md sm:flex-1"
          htmlFor={searchId}
        >
          <span className="sr-only">Buscar facturas registradas</span>
          <MagnifyingGlass
            aria-hidden="true"
            size={17}
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
          />{' '}
          <Input
            id={searchId}
            className="placeholder:text-muted-foreground pl-9"
            type="search"
            value={search}
            maxLength={120}
            placeholder="Buscar factura o proveedor…"
            onChange={(event) => {
              setSearch(event.target.value)
              setPage(0)
            }}
          />
        </label>

        <Button
          variant="outline"
          aria-expanded={panel === 'filters'}
          aria-controls={panelId}
          onPress={() => setPanel(panel === 'filters' ? null : 'filters')}
        >
          <SlidersHorizontal aria-hidden="true" size={16} />
          Filtros{filterCount ? ' · ' + filterCount : ''}
        </Button>
        <Button
          variant="outline"
          aria-expanded={panel === 'export'}
          aria-controls={panelId}
          onPress={() => setPanel(panel === 'export' ? null : 'export')}
        >
          <DownloadSimple aria-hidden="true" size={16} /> Exportar
        </Button>
        <Button className="max-sm:w-full" onPress={() => setEditing('new')}>
          <Plus aria-hidden="true" size={16} />
          Nueva factura
        </Button>
      </div>
      <div id={panelId} hidden={!panel}>
        {panel === 'filters' ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5 [&>*]:min-w-0">
            <SelectField
              label="Estado de la factura"
              value={status}
              onChange={(value) => {
                setStatus(value)
                setPage(0)
              }}
              options={[
                { value: 'all', label: 'Todas' },
                { value: 'draft', label: 'Borradores' },
                { value: 'pending', label: 'Pendientes' },
                { value: 'overdue', label: 'Vencidas' },
                { value: 'paid', label: 'Pagadas' },
                { value: 'credit', label: 'Abonos' },
              ]}
            />
            <>
              <SelectField
                label="Proyecto de la factura"
                value={projectFilter}
                options={[
                  { value: '', label: 'Todos' },
                  ...estimates.map((project) => ({ value: project.id, label: project.title })),
                ]}
                onChange={(value) => {
                  setProjectFilter(value)
                  setPage(0)
                }}
              />
              <SelectField
                label="Estado de exportación"
                value={exportState}
                options={[
                  { value: 'all', label: 'Todos' },
                  { value: 'new', label: 'Sin exportar' },
                  { value: 'changed', label: 'Cambios pendientes' },
                  { value: 'exported', label: 'Exportadas' },
                ]}
                onChange={(value) => {
                  setExportState(value)
                  setPage(0)
                }}
              />
            </>
            <SelectField
              label="Horizonte de vencimientos"
              value={horizon}
              onChange={setHorizon}
              options={[7, 15, 30, 60, 90].map((days) => ({
                value: String(days),
                label: days + ' días',
              }))}
            />

            <label className="text-sm" htmlFor={monthId}>
              <span className="mb-1 block">Mes contable</span>
              <Input
                id={monthId}
                type="month"
                value={month}
                onChange={(event) => {
                  setMonth(event.target.value)
                  setPage(0)
                }}
              />
            </label>
          </div>
        ) : null}
        {panel === 'export' ? (
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm" htmlFor={monthId}>
              <span className="mb-1 block">Mes contable</span>
              <Input
                id={monthId}
                type="month"
                value={month}
                onChange={(event) => {
                  setMonth(event.target.value)
                  setPage(0)
                }}
              />
            </label>

            <label className="text-sm" htmlFor={endMonthId}>
              <span className="mb-1 block">Último mes para exportar (opcional)</span>
              <Input
                id={endMonthId}
                type="month"
                value={endMonth}
                onChange={(event) => setEndMonth(event.target.value)}
              />
            </label>
            <Button
              variant="outline"
              isDisabled={!month || exporting}
              onPress={() => {
                if (exportLock.current) return
                exportLock.current = true
                setExporting(true)
                setError('')
                const period = month + ':' + endMonth
                if (exportAttempt.current.period !== period)
                  exportAttempt.current = { period, id: crypto.randomUUID() }
                void exportSupplierInvoices(
                  tenantId,
                  month,
                  exportAttempt.current.id,
                  endMonth || month,
                )
                  .then(() => {
                    exportAttempt.current = { period: '', id: '' }
                    void client.invalidateQueries({ queryKey: ['supplier-invoices', tenantId] })
                  })
                  .catch((cause: unknown) =>
                    setError(
                      cause instanceof Error
                        ? cause.message
                        : 'No se pudo preparar la exportación.',
                    ),
                  )
                  .finally(() => {
                    setExporting(false)
                    exportLock.current = false
                  })
              }}
            >
              {exporting ? 'Preparando ZIP…' : 'Exportar periodo'}
            </Button>

            <Button variant="ghost" onPress={() => setArchive(true)}>
              Historial de exportaciones
            </Button>
          </div>
        ) : null}
      </div>
      {filterCount || search ? (
        <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-sm">
          {month && <span>Mes contable · {month}</span>}
          {supplierId && (
            <Button
              variant="ghost"
              size="sm"
              onPress={() => {
                setSupplierId('')
                setPage(0)
              }}
            >
              Quitar filtro de proveedor
            </Button>
          )}
          <Button size="sm" variant="ghost" onPress={resetFilters}>
            Limpiar filtros
          </Button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      {list.isPending ? <output aria-live="polite">Cargando facturas…</output> : null}
      {list.isError ? (
        <p role="alert">
          No se pudieron cargar las facturas.{' '}
          <Button variant="outline" onPress={() => void list.refetch()}>
            Reintentar
          </Button>
        </p>
      ) : null}
      {list.data?.invoices.length === 0 ? (
        <div className="flex flex-col items-center gap-2 border-t px-3 py-12 text-center text-sm">
          <Receipt size={32} className="text-muted-foreground" aria-hidden="true" />
          <p className="font-semibold">
            {search || filterCount
              ? 'No hay facturas para estos filtros.'
              : 'Todavía no hay facturas recibidas.'}
          </p>
          <p className="text-muted-foreground">
            {search || filterCount
              ? 'Prueba con otro proveedor o limpia los filtros.'
              : 'Usa «Nueva factura» para registrar la primera y ver aquí sus vencimientos.'}
          </p>
        </div>
      ) : null}
      <ul className="divide-y not-empty:border-t">
        {list.data?.invoices.map((invoice) => {
          const draftNumber =
            typeof invoice.draft.number === 'string' ? invoice.draft.number.trim() : ''
          const pending = invoice.pending_cents ?? 0
          return (
            <li
              key={invoice.id}
              className="hover:bg-muted/50 grid gap-2 py-3 text-sm sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] sm:items-center"
            >
              <div className="min-w-0">
                <p className="font-medium break-words">
                  {invoice.number || draftNumber || 'Sin número'}
                </p>
                <p className="text-muted-foreground break-words">
                  {invoice.supplier_name || (invoice.status === 'draft' ? 'Borrador' : 'Proveedor')}
                  {invoice.issue_date ? ' · ' + invoice.issue_date : ''}
                </p>
              </div>
              {invoice.status === 'registered' ? (
                <div className="text-muted-foreground tabular-nums">
                  <p>
                    <strong className="text-foreground font-semibold">
                      {formatEuros(invoice.total_cents ?? 0)}
                    </strong>{' '}
                    ·{' '}
                    {(invoice.total_cents ?? 0) < 0
                      ? 'Saldo acreedor ' + formatEuros(invoice.credit_cents ?? 0)
                      : pending > 0
                        ? formatEuros(pending) + ' pendientes'
                        : 'Liquidada'}
                  </p>
                  {invoice.next_due_date ? (
                    <p>
                      {invoice.next_due_date < today ? 'Vencida el ' : 'Próximo plazo el '}
                      {invoice.next_due_date}
                    </p>
                  ) : null}
                </div>
              ) : (
                <span />
              )}
              <div>
                <Button
                  variant="ghost"
                  size="sm"
                  onPress={() =>
                    invoice.status === 'draft' ? setEditing(invoice) : setViewing(invoice)
                  }
                  aria-label={
                    (invoice.status === 'draft' ? 'Revisar borrador ' : 'Ver factura ') +
                    (invoice.number || draftNumber)
                  }
                >
                  {invoice.status === 'draft' ? 'Revisar' : 'Ver factura'}
                </Button>
              </div>
            </li>
          )
        })}
      </ul>
      {page > 0 || list.data?.hasMore ? (
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            isDisabled={page === 0}
            onPress={() => setPage(page - 1)}
          >
            Anterior
          </Button>
          <span className="text-muted-foreground text-sm">Página {page + 1}</span>
          <Button
            size="sm"
            variant="outline"
            isDisabled={!list.data?.hasMore}
            onPress={() => setPage(page + 1)}
          >
            Siguiente
          </Button>
        </div>
      ) : null}
    </div>
  )
}
