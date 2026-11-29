import {
  Button,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
} from '@doscientos/ui'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { loadVisitReport } from '../application/visit-report-actions'
import {
  reviewSavedVisitReport,
  type VisitReportReviewSection,
} from '../domain/visit-report-close-review'

type Props = {
  visitId: string
  tenantId: string
  userId: string
  disabled: boolean
  completing: boolean
  onReview: (section: VisitReportReviewSection) => void
  onConfirm: () => void
}

export function VisitReportCloseReview({
  visitId,
  tenantId,
  userId,
  disabled,
  completing,
  onReview,
  onConfirm,
}: Props) {
  const [open, setOpen] = useState(false)

  function review(section: VisitReportReviewSection) {
    setOpen(false)
    // Allow the dialog to restore trigger focus before moving to the report.
    requestAnimationFrame(() => onReview(section))
  }

  return (
    <DialogRoot open={open} onOpenChange={setOpen}>
      <DialogTrigger className="min-h-11" isDisabled={disabled}>
        {completing ? 'Completando…' : 'Completar visita'}
      </DialogTrigger>
      <DialogContent
        className="app-dialog max-h-[90dvh] w-full overflow-y-auto"
        showCloseButton={false}
      >
        <DialogHeader>
          <DialogTitle>Antes de completar la visita</DialogTitle>
          <DialogDescription>
            Revisa el parte guardado. Los avisos son opcionales; al confirmar se comprobarán los
            envíos pendientes.
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <ReviewBody
            visitId={visitId}
            tenantId={tenantId}
            userId={userId}
            disabled={disabled}
            onReview={review}
            onConfirm={() => {
              setOpen(false)
              onConfirm()
            }}
          />
        ) : null}
      </DialogContent>
    </DialogRoot>
  )
}

function ReviewBody({
  visitId,
  tenantId,
  userId,
  disabled,
  onReview,
  onConfirm,
}: Omit<Props, 'completing'>) {
  const report = useQuery({
    queryKey: ['visit-report', tenantId, visitId, userId],
    queryFn: () => loadVisitReport(tenantId, visitId),
    refetchOnMount: 'always',
    retry: false,
    enabled: !disabled,
  })
  const fresh = !disabled && report.isSuccess && report.isFetchedAfterMount && !report.isFetching
  const review = fresh ? reviewSavedVisitReport(report.data?.data ?? null) : null
  const warningCount = review ? Number(review.missingNotes) + Number(review.pendingChecks > 0) : 0
  let summary = 'Comprobando el parte guardado…'
  if (disabled) summary = 'Ahora mismo no se puede completar la visita.'
  else if (report.isError)
    summary = 'No se pudo consultar el parte guardado. Puedes abrirlo o continuar sin revisarlo.'
  else if (review)
    summary = warningCount
      ? warningCount === 1
        ? '1 aviso no bloqueante.'
        : `${warningCount} avisos no bloqueantes.`
      : 'El parte guardado no tiene avisos.'
  return (
    <>
      <output className="text-muted-foreground block text-sm">{summary}</output>
      {review && warningCount > 0 ? (
        <ul className="divide-border border-border divide-y rounded-lg border">
          {review.pendingChecks ? (
            <li className="space-y-2 p-3">
              <p className="text-sm font-medium">
                {review.pendingChecks === 1
                  ? '1 comprobación sin marcar'
                  : `${review.pendingChecks} comprobaciones sin marcar`}
              </p>
              <Button variant="outline" className="min-h-11" onPress={() => onReview('checklist')}>
                Ir a la lista de comprobación
              </Button>
            </li>
          ) : null}
          {review.missingNotes ? (
            <li className="space-y-2 p-3">
              <p className="text-sm font-medium">
                {review.hasReport ? 'No hay notas del técnico' : 'Aún no hay un parte guardado'}
              </p>
              <Button variant="outline" className="min-h-11" onPress={() => onReview('notes')}>
                Ir a las notas del técnico
              </Button>
            </li>
          ) : null}
        </ul>
      ) : null}
      {!disabled && report.isError ? (
        <Button variant="outline" className="min-h-11 self-start" onPress={() => onReview('notes')}>
          Abrir el parte
        </Button>
      ) : null}
      <DialogFooter>
        <DialogClose variant="outline" className="min-h-11">
          Volver
        </DialogClose>
        <Button className="min-h-11" isDisabled={disabled} onPress={onConfirm}>
          {!review
            ? 'Completar sin revisar'
            : warningCount > 0
              ? 'Completar de todos modos'
              : 'Confirmar y completar'}
        </Button>
      </DialogFooter>
    </>
  )
}
