import { Button, toast } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'

import { VisitMaterialsForReview } from '@/features/field-entries'

import { downloadClosedReportPdf, reviewClosedReport } from '../application/report-review-actions'
import {
  pendingReportReviewsQuery,
  visitReportReviewQuery,
} from '../application/report-review-queries'
import { loadClosedVisitReportVersion } from '../application/visit-report-actions'
import { ClosedVisitReport } from './closed-visit-report'
import { VisitQualityPanel } from './visit-quality-panel'

function usePendingReviews(tenantId: string, page: number) {
  return useQuery({
    ...pendingReportReviewsQuery(tenantId, page),
    refetchInterval: 60_000,
  })
}

export function ReportReviewTabLabel({ tenantId }: { tenantId: string }) {
  const query = usePendingReviews(tenantId, 0)
  const count = query.data?.items.length ?? 0
  return (
    <>
      Partes por revisar
      {count > 0 ? (
        <span className="bg-primary/10 text-primary rounded-full px-1.5 py-0.5 text-xs">
          <span className="sr-only">Pendientes: </span>
          {count}
          {query.data?.hasMore ? '+' : ''}
        </span>
      ) : null}
    </>
  )
}

export function ReportReviewInbox({
  tenantId,
  focusVisitId,
}: {
  tenantId: string
  /** Visit whose closed report was linked from billing: shown first and opened. */
  focusVisitId?: string | undefined
}) {
  const client = useQueryClient()
  const [page, setPage] = useState(0)
  const [openId, setOpenId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const inboxHeading = useRef<HTMLHeadingElement>(null)
  const reviewHeading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (openId) reviewHeading.current?.focus()
  }, [openId])
  const query = usePendingReviews(tenantId, page)
  const focused = useQuery({
    ...visitReportReviewQuery(tenantId, focusVisitId ?? ''),
    enabled: Boolean(focusVisitId),
  })
  const focusedPending = focused.data && !focused.data.reviewed ? focused.data.review : undefined
  const focusedId = focusedPending?.report_version_id
  const [autoOpened, setAutoOpened] = useState<string | null>(null)
  useEffect(() => {
    if (focusedId && autoOpened !== focusedId) {
      setAutoOpened(focusedId)
      setOpenId(focusedId)
    }
  }, [focusedId, autoOpened])
  const items = [
    ...(focusedPending ? [focusedPending] : []),
    ...(query.data?.items.filter((item) => item.report_version_id !== focusedId) ?? []),
  ]
  const selected = items.find((item) => item.report_version_id === openId)
  const openedReport = useQuery({
    queryKey: [
      'closed-visit-report-version',
      tenantId,
      selected?.visit_id,
      selected?.report_version_id,
    ],
    enabled: Boolean(selected),
    queryFn: () => {
      if (!selected) throw new Error('Parte no seleccionado')
      return loadClosedVisitReportVersion(tenantId, selected.visit_id, selected.report_version_id)
    },
  })

  async function review(id: string) {
    if (busy) return
    setBusy(true)
    try {
      await reviewClosedReport(tenantId, id)
      setOpenId(null)
      setPage(0)
      await client.invalidateQueries({ queryKey: ['pending-report-reviews', tenantId] })
      inboxHeading.current?.focus()
      toast.success('Parte marcado como revisado')
    } catch {
      toast.error('No se pudo confirmar la revisión. Inténtalo de nuevo.')
    } finally {
      setBusy(false)
    }
  }

  async function download(id: string) {
    if (busy) return
    setBusy(true)
    try {
      const pdf = await downloadClosedReportPdf(tenantId, id)
      const url = URL.createObjectURL(pdf)
      try {
        const link = document.createElement('a')
        link.href = url
        link.download = `parte-${id}.pdf`
        link.click()
      } finally {
        URL.revokeObjectURL(url)
      }
    } catch {
      toast.error('El PDF aún no está disponible o no se pudo descargar.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      className="border-border bg-card space-y-3 rounded-lg border p-4"
      aria-label="Partes pendientes de revisión"
    >
      <div>
        <h2 ref={inboxHeading} tabIndex={-1} className="font-semibold">
          Partes pendientes de revisión
        </h2>
        <p className="text-muted-foreground text-sm">
          Abre el parte cerrado y márcalo como revisado cuando termines.
        </p>
      </div>
      {focusVisitId ? (
        <div className="bg-muted/50 flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm">
          <span>
            {focused.isPending
              ? 'Buscando el parte de la visita…'
              : focused.isError
                ? 'No se pudo cargar el parte de esta visita.'
                : !focused.data
                  ? 'Esta visita todavía no tiene un parte cerrado.'
                  : focused.data.reviewed
                    ? 'El parte de esta visita ya está revisado.'
                    : 'Parte de la visita enlazada desde facturación.'}
          </span>
          <Link
            to="/facturas"
            search={{ tab: 'trabajos' }}
            className="text-primary inline-flex min-h-11 items-center font-medium underline"
          >
            Volver a facturación
          </Link>
        </div>
      ) : null}
      {query.isPending ? <p>Cargando partes…</p> : null}
      {query.isError ? <p role="alert">No se pudieron cargar los partes pendientes.</p> : null}
      {query.isSuccess && !items.length ? <p>No hay partes pendientes en esta página.</p> : null}
      <ul className="space-y-3">
        {items.map((report) => (
          <li
            key={report.report_version_id}
            className="border-border space-y-3 rounded-lg border p-3"
          >
            <h3 className="text-sm font-medium break-words">
              {report.visit_title || 'Visita'} · {report.client_name || 'Cliente'} · versión{' '}
              {report.version}
            </h3>
            <p className="text-muted-foreground text-xs">
              Cerrado el {new Date(report.closed_at).toLocaleString('es-ES')}
            </p>
            <Button
              variant={openId === report.report_version_id ? 'outline' : 'default'}
              size="sm"
              className="min-h-11"
              aria-expanded={openId === report.report_version_id}
              aria-controls={`revisar-parte-${report.report_version_id}`}
              isDisabled={busy}
              onPress={() =>
                setOpenId(openId === report.report_version_id ? null : report.report_version_id)
              }
            >
              {openId === report.report_version_id ? 'Ocultar parte' : 'Revisar parte'}
            </Button>
            <div
              id={`revisar-parte-${report.report_version_id}`}
              hidden={openId !== report.report_version_id}
            >
              {openId === report.report_version_id ? (
                <div className="space-y-3">
                  <h4 tabIndex={-1} ref={reviewHeading} className="text-sm font-medium">
                    Parte cerrado
                  </h4>
                  <ClosedVisitReport
                    tenantId={tenantId}
                    visitId={report.visit_id}
                    versionId={report.report_version_id}
                    showOfficeTiming
                  />
                  <VisitMaterialsForReview tenantId={tenantId} visitId={report.visit_id} />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="min-h-11"
                      isDisabled={busy}
                      onPress={() => void download(report.report_version_id)}
                    >
                      Descargar PDF
                    </Button>
                    <Button
                      size="sm"
                      className="min-h-11"
                      isDisabled={busy || !openedReport.data}
                      onPress={() => void review(report.report_version_id)}
                    >
                      Marcar como revisado
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {page > 0 || query.data?.hasMore ? (
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            isDisabled={page === 0 || busy}
            onPress={() => {
              setOpenId(null)
              setPage(page - 1)
            }}
          >
            Anterior
          </Button>
          <span className="text-sm">Página {page + 1}</span>
          <Button
            size="sm"
            variant="outline"
            isDisabled={!query.data?.hasMore || busy}
            onPress={() => {
              setOpenId(null)
              setPage(page + 1)
            }}
          >
            Siguiente
          </Button>
        </div>
      ) : null}
      <VisitQualityPanel tenantId={tenantId} />
    </section>
  )
}
