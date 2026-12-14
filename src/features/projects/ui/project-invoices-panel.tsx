import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  SegmentedControl,
  SegmentedControlItem,
  buttonVariants,
} from '@doscientos/ui'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'

import { can, useSession } from '@/features/auth'
import { formatEuros } from '@/shared/domain/money'
import { statusVariant } from '@/shared/domain/status'

import {
  listProjectDraftInvoices,
  listProjectIssuedInvoices,
  type ProjectInvoiceScope,
  type ProjectDraftOffsets,
} from '../application/project-actions'

const statuses = { issued: 'Emitida', sent: 'Enviada', paid: 'Cobrada' }
const formatter = new Intl.DateTimeFormat('es-ES', {
  dateStyle: 'medium',
  timeZone: 'Europe/Madrid',
})
const dateLabel = (value: string) => formatter.format(new Date(value))

export function ProjectInvoicesPanel({ scope }: { scope: ProjectInvoiceScope }) {
  const session = useSession()
  if (!session || session.tenantId !== scope.tenantId || !can(session.role, 'invoices:read')) {
    return null
  }
  return (
    <ProjectInvoices
      key={scope.tenantId + ':' + scope.estimateId}
      scope={scope}
      canWrite={can(session.role, 'invoices:write')}
    />
  )
}

function ProjectInvoices({ scope, canWrite }: { scope: ProjectInvoiceScope; canWrite: boolean }) {
  const [tab, setTab] = useState<'issued' | 'draft'>('issued')
  const [page, setPage] = useState(0)
  const [draftPage, setDraftPage] = useState(0)
  const [draftOffsets, setDraftOffsets] = useState<ProjectDraftOffsets[]>([
    { milestone: 0, work_extra: 0, contract_period: 0 },
  ])
  const offsets = draftOffsets[draftPage] ?? { milestone: 0, work_extra: 0, contract_period: 0 }
  const key = [
    'invoice-list',
    scope.tenantId,
    'project',
    scope.estimateId,
    scope.workOrderId,
    scope.contractId,
  ]
  const issued = useQuery({
    queryKey: [...key, 'issued', page],
    queryFn: ({ signal }) => listProjectIssuedInvoices(scope, page, signal),
    enabled: tab === 'issued',
    staleTime: 0,
  })
  const drafts = useQuery({
    queryKey: [...key, 'draft', offsets],
    queryFn: ({ signal }) => listProjectDraftInvoices(scope, offsets, signal),
    enabled: tab === 'draft',
    staleTime: 0,
  })
  const current = tab === 'issued' ? issued : drafts
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>Facturas</CardTitle>
        <SegmentedControl
          aria-label="Tipo de factura"
          value={tab}
          onChange={(value) => {
            if (value === 'issued' || value === 'draft') setTab(value)
          }}
        >
          <SegmentedControlItem value="issued">Emitidas</SegmentedControlItem>
          <SegmentedControlItem value="draft">Borradores</SegmentedControlItem>
        </SegmentedControl>
      </CardHeader>
      <CardContent className="space-y-3">
        {current.isPending ? (
          <output className="text-muted-foreground text-sm">Cargando facturas.</output>
        ) : current.isError ? (
          <div className="flex flex-wrap items-center gap-2 text-sm" role="alert">
            <p className="text-destructive">No se pudieron cargar las facturas.</p>
            <Button size="sm" variant="outline" onPress={() => void current.refetch()}>
              Reintentar
            </Button>
          </div>
        ) : tab === 'issued' ? (
          <>
            {issued.data?.items.length ? (
              <ul aria-label="Facturas emitidas" className="divide-border divide-y">
                {issued.data.items.map((row) => (
                  <li
                    key={row.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(5rem,auto)_minmax(5rem,auto)_minmax(8rem,auto)]"
                  >
                    <div className="min-w-0">
                      <Link
                        to="/facturas/$invoiceId"
                        params={{ invoiceId: row.id }}
                        className="text-primary rounded-sm font-medium wrap-anywhere underline-offset-4 hover:underline"
                      >
                        {row.number}
                      </Link>
                      <time
                        className="text-muted-foreground block text-xs"
                        dateTime={row.issued_at}
                      >
                        {dateLabel(row.issued_at)}
                      </time>
                    </div>
                    <Badge
                      className="justify-self-end sm:justify-self-start"
                      variant={statusVariant(
                        hasPartialPayment(row) ? 'pending' : row.settlement_status,
                      )}
                    >
                      {hasPartialPayment(row) ? 'Cobro parcial' : statuses[row.settlement_status]}
                    </Badge>
                    <span className="font-medium tabular-nums sm:justify-self-end">
                      {formatEuros(row.total_cents)}
                    </span>
                    {canWrite && row.total_cents > 0 && row.outstanding_cents > 0 ? (
                      <Link
                        to="/facturas/$invoiceId"
                        params={{ invoiceId: row.id }}
                        search={{ seccion: 'cobros' }}
                        className={buttonVariants({
                          variant: 'outline',
                          size: 'sm',
                          className: 'justify-self-end',
                        })}
                      >
                        Registrar cobro
                      </Link>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground text-sm">
                {page ? 'No hay más facturas.' : 'Todavía no hay facturas emitidas.'}
              </p>
            )}
            <InvoicePagination
              page={page}
              hasNext={Boolean(issued.data?.hasMore)}
              prev={() => setPage(page - 1)}
              next={() => setPage(page + 1)}
            />
          </>
        ) : (
          <>
            {drafts.data?.items.length ? (
              <ul aria-label="Borradores de factura" className="divide-border divide-y">
                {drafts.data.items.map((row) => (
                  <li
                    key={row.source + ':' + row.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(5rem,auto)_minmax(5rem,auto)_minmax(8rem,auto)]"
                  >
                    <div className="min-w-0">
                      <span className="font-medium wrap-anywhere">{row.concept}</span>
                      <time
                        className="text-muted-foreground block text-xs"
                        dateTime={row.created_at}
                      >
                        {dateLabel(row.created_at)}
                      </time>
                    </div>
                    <Badge
                      className="justify-self-end sm:justify-self-start"
                      variant={statusVariant('draft')}
                    >
                      Borrador
                    </Badge>
                    <span className="font-medium tabular-nums sm:justify-self-end">
                      {formatEuros(row.total_cents)}
                    </span>
                    {canWrite ? (
                      <Link
                        to="/facturas"
                        search={{ tab: 'borradores', fuente: row.source, borrador: row.id }}
                        className={buttonVariants({
                          variant: 'outline',
                          size: 'sm',
                          className: 'justify-self-end',
                        })}
                      >
                        {row.due_date && row.total_cents > 0
                          ? 'Emitir factura'
                          : 'Revisar borrador'}
                      </Link>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground text-sm">No hay borradores de factura.</p>
            )}
            <InvoicePagination
              page={draftPage}
              hasNext={Boolean(drafts.data?.nextOffsets)}
              prev={() => setDraftPage(draftPage - 1)}
              next={() => {
                if (!drafts.data?.nextOffsets) return
                setDraftOffsets([...draftOffsets.slice(0, draftPage + 1), drafts.data.nextOffsets])
                setDraftPage(draftPage + 1)
              }}
            />
          </>
        )}
      </CardContent>
    </Card>
  )
}

function hasPartialPayment(row: { outstanding_cents: number; total_cents: number }) {
  return row.outstanding_cents > 0 && row.outstanding_cents < row.total_cents
}

function InvoicePagination({
  page,
  hasNext,
  prev,
  next,
}: {
  page: number
  hasNext: boolean
  prev: () => void
  next: () => void
}) {
  if (page === 0 && !hasNext) return null
  return (
    <nav
      aria-label="Paginación de facturas"
      className="flex flex-wrap items-center justify-end gap-2"
    >
      <Button size="sm" variant="outline" isDisabled={page === 0} onPress={prev}>
        Anterior
      </Button>
      <span className="text-muted-foreground text-sm">Página {page + 1}</span>
      <Button size="sm" variant="outline" isDisabled={!hasNext} onPress={next}>
        Siguiente
      </Button>
    </nav>
  )
}
