import { Badge, Button, buttonVariants, toast } from '@doscientos/ui'
import { Link, useNavigate } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { z } from 'zod'

import {
  createMilestoneInvoiceDraft,
  loadOpenInvoiceDraft,
} from '@/features/invoices/application/invoice-draft-actions'
import { formatEuros } from '@/shared/domain/money'
import { printDocument } from '@/shared/lib/print-document'
import { useActionLock } from '@/shared/lib/use-action-lock'
import { useTenantData } from '@/shared/store/store'
import { DocumentPreview } from '@/shared/ui/document-preview'

import { cancelProforma } from '../application/proforma-actions'
import { proformaEstimateDefaults, type Proforma } from '../domain/proforma'
import { ProformaDocument } from './proforma-document'

export function ProformaDetail({
  proforma,
  onChanged,
}: {
  proforma: Proforma
  onChanged: () => Promise<unknown>
}) {
  const { tenant, estimates, invoices } = useTenantData()
  const documentRef = useRef<HTMLElement>(null)
  const [action, setAction] = useState<'cancel' | 'print' | 'draft' | null>(null)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const lock = useActionLock()
  const navigate = useNavigate()
  const active = !proforma.cancelled_at
  const origin = estimates.find((item) => item.id === proforma.estimate_id)
  const invoice =
    proforma.milestone_id &&
    invoices.find(
      (item) =>
        item.estimateId === proforma.estimate_id && item.milestoneId === proforma.milestone_id,
    )
  const expected =
    origin && proforma.milestone_id ? proformaEstimateDefaults(origin, proforma.milestone_id) : null
  const canReviewDraft =
    active && origin?.status === 'accepted' && Boolean(proforma.milestone_id) && !invoice
  const matchesMilestone =
    expected?.amount === proforma.total_cents && expected?.vat === proforma.vat_rate
  const email = z.string().email().safeParse(proforma.recipient.email?.trim())
  const title = `Proforma ${proforma.number}`

  async function run(next: NonNullable<typeof action>) {
    if (!active || !lock.acquire()) return
    setAction(next)
    try {
      if (next === 'print' && documentRef.current) await printDocument(documentRef.current, title)
      if (next === 'cancel') {
        await cancelProforma(tenant.id, proforma.id)
        await onChanged()
        setConfirmCancel(false)
        toast.success('Proforma anulada')
      }
      if (
        next === 'draft' &&
        canReviewDraft &&
        matchesMilestone &&
        proforma.estimate_id &&
        proforma.milestone_id
      ) {
        const borrador = await createMilestoneInvoiceDraft({
          tenantId: tenant.id,
          estimateId: proforma.estimate_id,
          milestoneId: proforma.milestone_id,
        })
        const draft = await loadOpenInvoiceDraft('milestone', tenant.id, borrador)
        if (!draft || draft.totalCents !== proforma.total_cents) {
          throw new Error(
            'El borrador no está disponible o su importe no coincide con la proforma.',
          )
        }
        await navigate({
          to: '/facturas',
          search: { tab: 'borradores', fuente: 'milestone', borrador },
        })
      }
    } catch (error) {
      toast.error(
        next === 'print'
          ? 'No se pudo preparar el PDF'
          : next === 'cancel'
            ? 'No se pudo anular la proforma'
            : 'No se pudo abrir el borrador',
        {
          description:
            error instanceof Error ? error.message : 'Comprueba la conexión y vuelve a intentarlo.',
        },
      )
    } finally {
      setAction(null)
      lock.release()
    }
  }

  return (
    <section className="space-y-4" aria-label={title}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold wrap-anywhere">
            {title} <Badge variant="outline">{active ? 'Preparada' : 'Anulada'}</Badge>
          </h2>
          <p className="text-muted-foreground text-sm">
            {proforma.concept} · {proforma.recipient.name}
          </p>
          <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums">
            {formatEuros(proforma.total_cents)}
          </p>
        </div>
        {active ? (
          <div className="flex flex-wrap gap-2">
            <Button onPress={() => void run('print')} isDisabled={Boolean(action)}>
              {action === 'print' ? 'Preparando PDF…' : 'Guardar PDF'}
            </Button>
            {email.success ? (
              <a
                className={buttonVariants({ variant: 'outline' })}
                href={`mailto:${encodeURIComponent(email.data)}?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`Hola,\n\nTe adjunto la proforma ${proforma.number}.\n\nGracias.`)}`}
              >
                Redactar correo
              </a>
            ) : null}
            <Button
              variant="outline"
              isDisabled={Boolean(action)}
              onPress={() => setConfirmCancel(true)}
            >
              Anular
            </Button>
          </div>
        ) : null}
      </header>
      {active && email.success ? (
        <p className="text-muted-foreground text-sm">
          Guarda el PDF y adjúntalo en tu correo. MenosLíos no confirma el envío.
        </p>
      ) : null}
      {confirmCancel && active ? (
        <div className="bg-destructive/5 border-destructive/30 flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm">
          <p>Se conservará la copia, pero quedará marcada como anulada.</p>
          <Button size="sm" isDisabled={Boolean(action)} onPress={() => void run('cancel')}>
            Confirmar anulación
          </Button>
          <Button
            size="sm"
            variant="outline"
            isDisabled={Boolean(action)}
            onPress={() => setConfirmCancel(false)}
          >
            Volver
          </Button>
        </div>
      ) : null}
      {proforma.estimate_id ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Link
            to="/presupuestos/$estimateId"
            params={{ estimateId: proforma.estimate_id }}
            search={{ seccion: 'gestion' }}
            className={buttonVariants({ size: 'sm', variant: 'outline' })}
          >
            Ver presupuesto {proforma.estimate_number}
          </Link>
          {invoice ? (
            <Link
              to="/facturas/$invoiceId"
              params={{ invoiceId: invoice.id }}
              className={buttonVariants({ size: 'sm', variant: 'outline' })}
            >
              Factura del plazo: {invoice.number}
            </Link>
          ) : null}
          {canReviewDraft && matchesMilestone ? (
            <Button
              size="sm"
              variant="outline"
              isDisabled={Boolean(action)}
              onPress={() => void run('draft')}
            >
              Revisar borrador del plazo
            </Button>
          ) : null}
          {canReviewDraft && !matchesMilestone ? (
            <p className="text-muted-foreground">
              Los importes no coinciden con el plazo del presupuesto. Revisa el presupuesto antes de
              facturar.
            </p>
          ) : null}
        </div>
      ) : null}
      <DocumentPreview label="de la proforma">
        <ProformaDocument proforma={proforma} documentRef={documentRef} />
      </DocumentPreview>
    </section>
  )
}
