import { Badge, Button, Card, CardContent, toast } from '@doscientos/ui'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'

import { can, useSession } from '@/features/auth'
import { formatEuros } from '@/shared/domain/money'
import { statusVariant } from '@/shared/domain/status'
import type { Invoice, InvoiceStatus } from '@/shared/domain/types'
import { todayInMadrid } from '@/shared/lib/date-range'
import { printDocument } from '@/shared/lib/print-document'
import { sendDocument } from '@/shared/lib/send-document'
import { useActionLock } from '@/shared/lib/use-action-lock'
import { openWhatsapp } from '@/shared/lib/whatsapp'
import { refreshStore, useTenantData } from '@/shared/store/store'
import { DocumentPreview } from '@/shared/ui/document-preview'
import { fieldIcons } from '@/shared/ui/field-icons'
import { SelectField } from '@/shared/ui/form'
import { PageNotFound } from '@/shared/ui/page-states'
import { WorkspacePageHeading, WorkspacePageTabs } from '@/shared/ui/workspace-page-chrome'

import {
  invoiceOutstandingCents,
  registerInvoicePayment,
  type PaymentMethod,
} from '../application/invoice-actions'
import { isCollectionOverdue } from '../domain/invoice-collection'
import type { InvoiceSection } from '../domain/invoice-navigation'
import { invoiceReminderFacts } from '../domain/invoice-reminder'
import { InvoiceDocument } from './invoice-document'
import { InvoiceNavigation } from './invoice-navigation'
import { InvoicePaymentHistory } from './invoice-payment-history'
import { InvoicePublicLinkManager } from './invoice-public-link-manager'
import { InvoiceReminderDialog } from './invoice-reminder-dialog'

const statusConfig: Record<
  InvoiceStatus,
  { label: string; variant: ReturnType<typeof statusVariant> }
> = {
  issued: { label: 'Emitida', variant: statusVariant('issued') },
  sent: { label: 'Enviada', variant: statusVariant('sent') },
  paid: { label: 'Cobrada', variant: statusVariant('paid') },
}

export function InvoiceDetailPage({
  invoiceId,
  section = 'resumen',
}: {
  invoiceId: string
  section?: InvoiceSection
}) {
  const { invoices, clients, tenant, estimates } = useTenantData()
  const session = useSession()
  const documentRef = useRef<HTMLElement>(null)
  const [printing, setPrinting] = useState(false)
  const [sending, setSending] = useState(false)
  const sendLock = useActionLock()
  const invoice = invoices.find((i) => i.id === invoiceId)

  if (!invoice) {
    return (
      <PageNotFound
        title="Esta factura ya no existe"
        description="Puede que la hayas borrado. Vuelve a la lista para ver las que tienes."
        backTo="/facturas"
        backLabel="Ver mis facturas"
      />
    )
  }

  const client = clients.find((c) => c.id === invoice.clientId)
  const estimate = invoice.estimateId
    ? estimates.find((e) => e.id === invoice.estimateId)
    : undefined
  const { label, variant } = statusConfig[invoice.status]
  const overdue = isCollectionOverdue(invoice, todayInMadrid())
  const reminderFacts =
    invoice.tenantId === tenant.id && can(session?.role, 'invoices:read')
      ? invoiceReminderFacts(invoice)
      : null

  async function send(inv: Invoice) {
    if (!client?.email) {
      toast.error('No se envió', {
        description: 'El cliente no tiene email. Añádelo en Clientes y vuelve a enviar.',
      })
      return
    }
    if (!sendLock.acquire()) return
    setSending(true)
    try {
      const sent = await sendDocument('invoice', inv.id)
      if (sent) await refreshStore()
    } catch {
      toast.error('No se pudo confirmar el envío de la factura', {
        description: 'Comprueba el estado antes de volver a enviarla.',
      })
    } finally {
      sendLock.release()
      setSending(false)
    }
  }

  async function download() {
    if (!documentRef.current || !invoice) return
    setPrinting(true)
    try {
      await printDocument(documentRef.current, `Factura ${invoice.number}`)
    } catch {
      toast.error('No se pudo preparar el PDF', {
        description: 'Comprueba que el logo y los estilos se hayan cargado y vuelve a intentarlo.',
      })
    } finally {
      setPrinting(false)
    }
  }

  return (
    <div className="space-y-6">
      <nav
        aria-label="Ruta de facturas"
        className="text-muted-foreground flex flex-wrap gap-2 text-sm"
      >
        <Link to="/facturas" className="hover:text-foreground">
          Facturas
        </Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page" className="text-foreground">
          Factura {invoice.number}
        </span>
      </nav>
      <WorkspacePageHeading
        title={`Factura ${invoice.number}`}
        actions={
          <>
            <Badge variant={variant}>{label}</Badge>
            <Button isDisabled={printing} onPress={() => void download()}>
              {fieldIcons.file}
              {printing ? 'Preparando PDF…' : 'Descargar PDF'}
            </Button>
            <Button variant="outline" isPending={sending} onPress={() => void send(invoice)}>
              {fieldIcons.mail}
              {sending ? 'Enviando…' : 'Enviar por email'}
            </Button>
            <Button
              variant="outline"
              onPress={() => {
                const owed = formatEuros(invoiceOutstandingCents(invoice))
                openWhatsapp(
                  client?.phone ?? '',
                  `Hola ${client?.name ?? ''}, te paso la factura ${invoice.number} (${invoice.concept}) por ${owed}, vence el ${invoice.dueDate}. Gracias, ${tenant.name}.`,
                )
              }}
            >
              WhatsApp
            </Button>
          </>
        }
      />
      <WorkspacePageTabs>
        <InvoiceNavigation invoiceId={invoice.id} section={section} />
      </WorkspacePageTabs>
      <p className="max-w-2xl text-sm">
        <span className="font-medium">{client?.name ?? 'Sin cliente'}</span>
        <span className="text-muted-foreground">{` · Emitida el ${invoice.issuedAt}`}</span>
      </p>
      {section === 'resumen' ? (
        <section aria-label="Resumen" className="space-y-4">
          <Card>
            <CardContent className="space-y-5">
              <div className="space-y-1 border-b pb-5">
                <p className="text-muted-foreground text-xs">Importe de la factura</p>
                <p className="text-3xl font-semibold tracking-tight tabular-nums">
                  {formatEuros(invoice.totalCents)}
                </p>
              </div>
              <dl className="space-y-3 text-sm">
                <Detail label="Concepto" value={invoice.concept} />
                <Detail label="Cliente" value={client?.name ?? 'Sin cliente'} />
                <Detail label="Emitida" value={invoice.issuedAt} />
                <Detail label="Estado documental" value="Emitida" />
                <Detail
                  label="Entrega por email"
                  value={
                    invoice.emailAcceptedAt
                      ? `Aceptada por el proveedor el ${new Date(invoice.emailAcceptedAt).toLocaleString('es-ES')}`
                      : 'Sin envío confirmado'
                  }
                />
                <Detail
                  label="Saldo pendiente"
                  value={formatEuros(invoiceOutstandingCents(invoice))}
                />
                <Detail
                  label="Vence"
                  value={`${invoice.dueDate || '—'}${overdue ? ' · vencida' : ''}`}
                  danger={overdue}
                />
                <div>
                  <dt className="text-muted-foreground text-xs">
                    {invoice.contractPeriodId
                      ? 'Contrato de origen'
                      : invoice.workExtraId
                        ? 'Trabajo de origen'
                        : 'Presupuesto'}
                  </dt>
                  <dd>
                    {estimate ? (
                      <Link
                        to="/presupuestos/$estimateId"
                        params={{ estimateId: estimate.id }}
                        className="underline-offset-4 hover:underline"
                      >
                        {estimate.number}
                      </Link>
                    ) : (
                      ((invoice.contractPeriodId
                        ? invoice.snapshot?.contractTitle
                        : invoice.snapshot?.workTitle) ?? '—')
                    )}
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>
        </section>
      ) : null}
      <section aria-label="Documento" hidden={section !== 'documento'}>
        <DocumentPreview>
          <InvoiceDocument
            invoice={invoice}
            client={client}
            tenant={tenant}
            estimateNumber={estimate?.number}
            documentRef={documentRef}
          />
        </DocumentPreview>
      </section>
      {section === 'cobros' ? (
        <section aria-label="Cobros" className="space-y-5">
          {reminderFacts && session ? (
            <InvoiceReminderDialog
              key={JSON.stringify([tenant.id, invoice.id, reminderFacts])}
              tenantId={tenant.id}
              userId={session.userId}
              facts={reminderFacts}
            />
          ) : null}
          <PaymentForm key={invoice.paidCents} invoice={invoice} />
          <InvoicePaymentHistory tenantId={invoice.tenantId} invoiceId={invoice.id} />
          {can(session?.role, 'invoices:write') ? (
            <InvoicePublicLinkManager invoice={invoice} client={client} tenant={tenant} />
          ) : null}
        </section>
      ) : null}
    </div>
  )
}

/** Registers a payment; the amount starts as everything still owed, so one click closes the invoice. */
function PaymentForm({ invoice }: { invoice: Invoice }) {
  const queryClient = useQueryClient()
  const owed = invoiceOutstandingCents(invoice)
  const [amount, setAmount] = useState((owed / 100).toFixed(2))
  const [date, setDate] = useState(todayInMadrid)
  const [method, setMethod] = useState<PaymentMethod>('transfer')
  const [busy, setBusy] = useState(false)
  const paymentLock = useActionLock()
  if (invoice.status === 'paid') return null
  const cents = Math.round(Number(amount.replace(',', '.')) * 100)
  const valid = Number.isSafeInteger(cents) && cents > 0 && cents <= owed

  async function submitPayment() {
    if (!valid || busy || !paymentLock.acquire()) return
    setBusy(true)
    try {
      const result = await registerInvoicePayment(invoice.id, cents, method, date)
      if (!result.ok) {
        toast.error('No se registró el cobro', { description: result.error })
        return
      }
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['invoice-payment-history', invoice.tenantId, invoice.id],
        }),
        queryClient.invalidateQueries({ queryKey: ['invoice-list', invoice.tenantId] }),
        queryClient.invalidateQueries({
          queryKey: ['accounting-projects', invoice.tenantId],
        }),
        queryClient.invalidateQueries({
          queryKey: ['invoice-collection-totals', invoice.tenantId],
        }),
      ])
    } catch {
      toast.error('No se pudo confirmar el cobro', {
        description: 'Comprueba el historial de la factura antes de volver a registrarlo.',
      })
    } finally {
      paymentLock.release()
      setBusy(false)
    }
  }

  return (
    <section aria-label="Registrar cobro" className="space-y-2 text-sm">
      <h2 className="text-sm font-semibold">Registrar cobro</h2>
      <dl>
        <Detail label="Cobrado hasta ahora" value={formatEuros(invoice.paidCents)} />
        <Detail label="Pendiente" value={formatEuros(owed)} />
      </dl>
      <div className="flex flex-col gap-2 sm:flex-row xl:flex-col">
        <input
          aria-label="Importe cobrado (€)"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="border-input bg-background min-w-0 rounded-md border px-2 py-1.5 tabular-nums"
        />
        <input
          type="date"
          aria-label="Fecha del cobro"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="border-input bg-background min-w-0 rounded-md border px-2 py-1.5"
        />
      </div>
      <SelectField
        label="Método de cobro"
        value={method}
        options={[
          { value: 'transfer', label: 'Transferencia' },
          { value: 'cash', label: 'Efectivo' },
          { value: 'card', label: 'Tarjeta' },
          { value: 'other', label: 'Otro' },
        ]}
        onChange={(value) => setMethod(value as PaymentMethod)}
      />
      <Button isDisabled={!valid || busy} onPress={() => void submitPayment()}>
        {busy
          ? 'Registrando…'
          : cents >= owed
            ? 'Registrar cobro completo'
            : 'Registrar cobro parcial'}
      </Button>
    </section>
  )
}

function Detail({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <div>
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className={danger ? 'text-destructive font-medium' : undefined}>{value}</dd>
    </div>
  )
}
