import { Badge, Button, Card, CardContent, CardHeader, CardTitle, toast } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'

import { can, useSession } from '@/features/auth'
import { createContractPeriodInvoiceDraft } from '@/features/contracts/application/contract-billing-actions'
import {
  invoiceOutstandingCents,
  registerInvoicePayment,
  type PaymentMethod,
} from '@/features/invoices/application/invoice-actions'
import {
  createMilestoneInvoiceDraft,
  createWorkExtraInvoiceDraft,
  issueInvoiceDraft,
  invoiceDraftsQueryKey,
  updateInvoiceDraft,
} from '@/features/invoices/application/invoice-draft-actions'
import { createInvoicePublicLink } from '@/features/invoices/application/invoice-public-link-actions'
import {
  createInvoicePublicLinkAttempt,
  invoicePublicLinkUrl,
} from '@/features/invoices/domain/invoice-public-link'
import { estimateTotals, milestoneAmounts } from '@/shared/domain/estimate'
import { formatEuros } from '@/shared/domain/money'
import { statusVariant } from '@/shared/domain/status'
import type { Estimate, Invoice } from '@/shared/domain/types'
import { todayInMadrid } from '@/shared/lib/date-range'
import { sendDocument } from '@/shared/lib/send-document'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { openWhatsapp, whatsappLink } from '@/shared/lib/whatsapp'
import { currentTenantData, refreshStore, useTenantData } from '@/shared/store/store'
import { invoiceFromRow } from '@/shared/store/supabase-mappers'
import { SelectField, TextField } from '@/shared/ui/form'

import { projectHistoryKey } from '../application/project-history-actions'

type DraftRow = {
  id: string
  source: 'milestone' | 'work_extra' | 'contract_period'
  origin_id: string
  milestone_id?: string
  concept: string
  total_cents: number
  due_date: string | null
  revision: number
}
type WorkExtra = { id: string; description: string }
type ContractPeriod = {
  id: string
  cycle_index: number
  period_start_on: string
  period_end_on: string
  pricing_status: 'priced' | 'requires_review'
  net_cents: number | null
  vat_rate: number
}

async function loadProjectBilling(
  tenantId: string,
  estimateId: string,
  workOrderId: string | null,
  contractId: string | null,
) {
  const db = createBrowserSupabaseClient()
  const [invoiceResult, draftResult, extrasResult, periodsResult] = await Promise.all([
    db
      .from('invoices')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('estimate_id', estimateId)
      .order('issued_at', { ascending: false })
      .order('id', { ascending: false }),
    db
      .from('invoice_milestone_drafts')
      .select('id,milestone_id,concept,total_cents,due_date,revision')
      .eq('tenant_id', tenantId)
      .eq('estimate_id', estimateId)
      .eq('status', 'draft')
      .order('created_at', { ascending: false }),
    workOrderId
      ? db
          .from('work_order_extras')
          .select('id,description')
          .eq('tenant_id', tenantId)
          .eq('work_order_id', workOrderId)
          .eq('status', 'approved')
      : Promise.resolve({ data: [], error: null }),
    contractId
      ? db
          .from('contract_billing_periods')
          .select('id,cycle_index,period_start_on,period_end_on,pricing_status,net_cents,vat_rate')
          .eq('tenant_id', tenantId)
          .eq('contract_id', contractId)
      : Promise.resolve({ data: [], error: null }),
  ])
  if (invoiceResult.error) throw new Error(invoiceResult.error.message)
  if (draftResult.error) throw new Error(draftResult.error.message)
  if (extrasResult.error) throw new Error(extrasResult.error.message)
  if (periodsResult.error) throw new Error(periodsResult.error.message)
  const extras = (extrasResult.data ?? []) as WorkExtra[]
  const periods = (periodsResult.data ?? []) as ContractPeriod[]
  const extraIds = extras.map((row) => row.id)
  const periodIds = periods.map((row) => row.id)
  const [extraInvoices, periodInvoices, extraDrafts, periodDrafts] = await Promise.all([
    extraIds.length
      ? db.from('invoices').select('*').eq('tenant_id', tenantId).in('work_extra_id', extraIds)
      : Promise.resolve({ data: [], error: null }),
    periodIds.length
      ? db
          .from('invoices')
          .select('*')
          .eq('tenant_id', tenantId)
          .in('contract_period_id', periodIds)
      : Promise.resolve({ data: [], error: null }),
    extraIds.length
      ? db
          .from('invoice_work_extra_drafts')
          .select('id,work_extra_id,concept,total_cents,due_date,revision')
          .eq('tenant_id', tenantId)
          .in('work_extra_id', extraIds)
          .eq('status', 'draft')
      : Promise.resolve({ data: [], error: null }),
    periodIds.length
      ? db
          .from('invoice_contract_period_drafts')
          .select('id,contract_period_id,concept,total_cents,due_date,revision')
          .eq('tenant_id', tenantId)
          .in('contract_period_id', periodIds)
          .eq('status', 'draft')
      : Promise.resolve({ data: [], error: null }),
  ])
  if (extraInvoices.error) throw new Error(extraInvoices.error.message)
  if (periodInvoices.error) throw new Error(periodInvoices.error.message)
  if (extraDrafts.error) throw new Error(extraDrafts.error.message)
  if (periodDrafts.error) throw new Error(periodDrafts.error.message)
  const invoiceRows = [
    ...(invoiceResult.data ?? []),
    ...(extraInvoices.data ?? []),
    ...(periodInvoices.data ?? []),
  ] as unknown as Record<string, unknown>[]
  return {
    invoices: [
      ...new Map(
        invoiceRows.map((row) => [String(row.id), invoiceFromRow(row) as Invoice]),
      ).values(),
    ],
    drafts: [
      ...(
        (draftResult.data ?? []) as Array<
          Omit<DraftRow, 'source' | 'origin_id'> & { milestone_id: string }
        >
      ).map((draft) => ({
        ...draft,
        source: 'milestone' as const,
        origin_id: draft.milestone_id,
      })),
      ...(
        (extraDrafts.data ?? []) as Array<
          Omit<DraftRow, 'source' | 'origin_id' | 'milestone_id'> & {
            work_extra_id: string
          }
        >
      ).map((draft) => ({
        ...draft,
        source: 'work_extra' as const,
        origin_id: draft.work_extra_id,
      })),
      ...(
        (periodDrafts.data ?? []) as Array<
          Omit<DraftRow, 'source' | 'origin_id' | 'milestone_id'> & {
            contract_period_id: string
          }
        >
      ).map((draft) => ({
        ...draft,
        source: 'contract_period' as const,
        origin_id: draft.contract_period_id,
      })),
    ],
    extras,
    periods,
  }
}

function dateLabel(date: string | null | undefined) {
  if (!date) return 'Sin fecha de vencimiento'
  return new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' }).format(
    new Date(`${date.slice(0, 10)}T12:00:00`),
  )
}

export function ProjectBillingPanel({
  tenantId,
  estimate,
  workOrderId,
  contractId,
}: {
  tenantId: string
  estimate: Estimate
  workOrderId: string | null
  contractId: string | null
}) {
  const session = useSession()
  const { tenant, clients } = useTenantData()
  const queryClient = useQueryClient()
  const [busyMilestone, setBusyMilestone] = useState<string | null>(null)
  const [busyInvoice, setBusyInvoice] = useState<string | null>(null)
  const [paymentInvoiceId, setPaymentInvoiceId] = useState<string | null>(null)
  const [busyOrigin, setBusyOrigin] = useState<string | null>(null)
  const [busyDraft, setBusyDraft] = useState<string | null>(null)
  const [draftDueDates, setDraftDueDates] = useState<Record<string, string>>({})
  const [paymentDate, setPaymentDate] = useState(todayInMadrid())
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('transfer')
  const issueOperationIds = useRef(new Map<string, string>())
  const client = clients.find((candidate) => candidate.id === estimate.clientId)
  const clientEmail = client?.email ?? ''
  const clientPhone = client?.phone ?? ''
  const queryKey = ['project-billing', tenantId, estimate.id] as const
  const query = useQuery({
    queryKey,
    queryFn: () => loadProjectBilling(tenantId, estimate.id, workOrderId, contractId),
  })
  const canWrite = can(session?.role, 'invoices:write')
  const data = query.data
  const draftByMilestone = new Map(
    (data?.drafts ?? [])
      .filter((draft) => draft.source === 'milestone')
      .map((draft) => [draft.origin_id, draft]),
  )
  const invoicedMilestones = new Set(
    (data?.invoices ?? []).flatMap((invoice) => (invoice.milestoneId ? [invoice.milestoneId] : [])),
  )
  const milestones = milestoneAmounts(estimate.milestones, estimateTotals(estimate).totalCents)
  const issuedExtras = new Set(
    (data?.invoices ?? []).flatMap((invoice) => (invoice.workExtraId ? [invoice.workExtraId] : [])),
  )
  const issuedPeriods = new Set(
    (data?.invoices ?? []).flatMap((invoice) =>
      invoice.contractPeriodId ? [invoice.contractPeriodId] : [],
    ),
  )

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey }),
      queryClient.invalidateQueries({ queryKey: projectHistoryKey(tenantId, estimate.id) }),
      queryClient.invalidateQueries({ queryKey: ['accounting-projects', tenantId] }),
      queryClient.invalidateQueries({ queryKey: ['invoice-list', tenantId] }),
      queryClient.invalidateQueries({
        queryKey: ['invoice-collection-totals', tenantId],
      }),
      queryClient.invalidateQueries({
        queryKey: invoiceDraftsQueryKey('milestone', tenantId),
      }),
      queryClient.invalidateQueries({
        queryKey: invoiceDraftsQueryKey('work_extra', tenantId),
      }),
      queryClient.invalidateQueries({
        queryKey: invoiceDraftsQueryKey('contract_period', tenantId),
      }),
    ])
  }

  async function createDraft(milestoneId: string) {
    if (!canWrite || busyMilestone) return
    setBusyMilestone(milestoneId)
    try {
      await createMilestoneInvoiceDraft({
        tenantId,
        estimateId: estimate.id,
        milestoneId,
      })
      await refresh()
      toast.success('Borrador de factura creado', {
        description: 'Puedes revisarlo y emitirlo desde Facturas.',
      })
    } catch (error) {
      toast.error('No se pudo crear el borrador', {
        description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
      })
    } finally {
      setBusyMilestone(null)
    }
  }

  async function createOriginDraft(source: 'work_extra' | 'contract_period', originId: string) {
    if (!canWrite || busyOrigin) return
    setBusyOrigin(originId)
    try {
      if (source === 'work_extra')
        await createWorkExtraInvoiceDraft({ tenantId, extraId: originId })
      else await createContractPeriodInvoiceDraft(tenantId, originId)
      await refresh()
      toast.success('Borrador de factura creado', {
        description: 'Puedes revisarlo y emitirlo desde Facturas.',
      })
    } catch (error) {
      toast.error('No se pudo crear el borrador', {
        description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
      })
    } finally {
      setBusyOrigin(null)
    }
  }

  async function issueAndDeliver(draft: DraftRow, channel: 'email' | 'whatsapp') {
    const dueDate = draftDueDates[draft.id] ?? draft.due_date ?? ''
    if (!canWrite || busyDraft || !dueDate) return
    if (channel === 'email' && !clientEmail) {
      toast.error('El cliente no tiene email', {
        description: 'Añade una dirección en su ficha y vuelve a intentarlo.',
      })
      return
    }
    if (channel === 'whatsapp' && !clientPhone) {
      toast.error('El cliente no tiene teléfono', {
        description: 'Añade un teléfono en su ficha y vuelve a intentarlo.',
      })
      return
    }

    const whatsappWindow = channel === 'whatsapp' ? window.open('about:blank', '_blank') : null
    if (whatsappWindow) whatsappWindow.opener = null
    const operationId = issueOperationIds.current.get(draft.id) ?? crypto.randomUUID()
    issueOperationIds.current.set(draft.id, operationId)
    setBusyDraft(draft.id)
    let issued = false
    try {
      const revision =
        dueDate === draft.due_date
          ? draft.revision
          : await updateInvoiceDraft({
              source: draft.source,
              tenantId,
              draftId: draft.id,
              revision: draft.revision,
              concept: draft.concept,
              dueDate,
            })
      const invoiceId = await issueInvoiceDraft({
        source: draft.source,
        tenantId,
        draftId: draft.id,
        revision,
        operationId,
        templateId: tenant.documentLibrary?.defaultInvoiceId ?? null,
      })
      issued = true
      await Promise.all([refreshStore(), refresh()])

      if (channel === 'email') {
        await sendDocument('invoice', invoiceId)
        await refreshStore()
      } else {
        const attempt = createInvoicePublicLinkAttempt()
        await createInvoicePublicLink(tenantId, invoiceId, attempt)
        const invoice = currentTenantData()?.invoices.find((item) => item.id === invoiceId)
        const url = invoicePublicLinkUrl(window.location.origin, attempt.token)
        const message = `Hola ${client?.name ?? ''}, te comparto la factura${
          invoice ? ` ${invoice.number}` : ''
        } por ${formatEuros(draft.total_cents)}: ${url}`
        const whatsappUrl = whatsappLink(clientPhone, message)
        if (whatsappWindow) whatsappWindow.location.replace(whatsappUrl)
        else openWhatsapp(clientPhone, message)
      }
      issueOperationIds.current.delete(draft.id)
    } catch (error) {
      whatsappWindow?.close()
      await Promise.all([refreshStore(), refresh()]).catch(() => undefined)
      toast.error(
        issued ? 'La factura se emitió, pero no se pudo enviar' : 'No se pudo emitir la factura',
        {
          description: error instanceof Error ? error.message : 'Recarga e inténtalo de nuevo.',
        },
      )
    } finally {
      setBusyDraft(null)
    }
  }

  async function registerFullPayment(invoice: Invoice) {
    const due = invoiceOutstandingCents(invoice)
    if (!canWrite || due <= 0 || busyInvoice || paymentInvoiceId !== invoice.id) return
    setBusyInvoice(invoice.id)
    try {
      const result = await registerInvoicePayment(invoice.id, due, paymentMethod, paymentDate)
      if (!result.ok) {
        toast.error('No se pudo registrar el cobro', {
          description: result.error,
        })
        return
      }
      toast.success('Cobro completo registrado')
      setPaymentInvoiceId(null)
      await refresh()
    } catch (error) {
      toast.error('No se pudo registrar el cobro', {
        description: error instanceof Error ? error.message : 'Recarga e inténtalo de nuevo.',
      })
    } finally {
      setBusyInvoice(null)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Facturas del proyecto</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        {query.isPending ? (
          <p className="text-muted-foreground text-sm">Cargando facturas…</p>
        ) : null}
        {query.isError ? (
          <div className="space-y-2" role="alert">
            <p className="text-destructive text-sm">
              No se pudieron cargar las facturas del proyecto.
            </p>
            <Button size="sm" variant="outline" onPress={() => void query.refetch()}>
              Reintentar
            </Button>
          </div>
        ) : null}
        {data ? (
          <>
            <section className="space-y-2" aria-label="Facturas emitidas del proyecto">
              <h3 className="font-medium">Emitidas y cobradas</h3>
              {data.invoices.length === 0 ? (
                <p className="text-muted-foreground text-sm">Todavía no hay facturas emitidas.</p>
              ) : (
                <ul className="divide-border divide-y rounded-lg border">
                  {data.invoices.map((invoice) => {
                    const paid = invoice.status === 'paid'
                    const isPaymentFormOpen = paymentInvoiceId === invoice.id
                    return (
                      <li
                        key={invoice.id}
                        className="flex flex-wrap items-center justify-between gap-3 p-3"
                      >
                        <div className="min-w-0 space-y-1 text-sm">
                          <Link
                            to="/facturas/$invoiceId"
                            params={{ invoiceId: invoice.id }}
                            className="text-primary font-medium underline"
                          >
                            {invoice.number} · {invoice.concept}
                          </Link>
                          <p className="text-muted-foreground">
                            Emitida {dateLabel(invoice.issuedAt)} · Vence{' '}
                            {dateLabel(invoice.dueDate)}
                          </p>
                          <p className="tabular-nums">
                            {formatEuros(invoice.totalCents)} · Cobrado{' '}
                            {formatEuros(invoice.paidCents)}
                            {!paid
                              ? ` · Pendiente ${formatEuros(invoiceOutstandingCents(invoice))}`
                              : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge variant={paid ? statusVariant('paid') : statusVariant('pending')}>
                            {paid ? 'Pagada' : 'Pendiente'}
                          </Badge>
                          {!paid && canWrite ? (
                            <Button
                              size="sm"
                              isDisabled={busyInvoice !== null}
                              variant={isPaymentFormOpen ? 'outline' : 'default'}
                              onPress={() =>
                                setPaymentInvoiceId(isPaymentFormOpen ? null : invoice.id)
                              }
                            >
                              {isPaymentFormOpen ? 'Cancelar' : 'Registrar cobro completo'}
                            </Button>
                          ) : null}
                        </div>
                        {isPaymentFormOpen ? (
                          <div className="bg-muted/20 grid w-full basis-full gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
                            <TextField
                              label="Fecha del cobro"
                              type="date"
                              placeholder="dd/mm/aaaa"
                              value={paymentDate}
                              onChange={setPaymentDate}
                            />
                            <SelectField
                              label="Método de cobro"
                              value={paymentMethod}
                              options={[
                                { value: 'transfer', label: 'Transferencia' },
                                { value: 'cash', label: 'Efectivo' },
                                { value: 'card', label: 'Tarjeta' },
                                { value: 'other', label: 'Otro' },
                              ]}
                              onChange={(value) => setPaymentMethod(value as PaymentMethod)}
                            />
                            <Button
                              variant="outline"
                              isDisabled={busyInvoice !== null}
                              onPress={() => setPaymentInvoiceId(null)}
                            >
                              Cancelar
                            </Button>
                            <Button
                              isDisabled={busyInvoice !== null}
                              onPress={() => void registerFullPayment(invoice)}
                            >
                              {busyInvoice === invoice.id ? 'Registrando…' : 'Confirmar cobro'}
                            </Button>
                            <p className="text-muted-foreground text-xs sm:col-span-4">
                              Se registrarán {formatEuros(invoiceOutstandingCents(invoice))} como
                              pago completo de esta factura.
                            </p>
                          </div>
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
            <section className="space-y-2" aria-label="Borradores futuros del proyecto">
              <div>
                <h3 className="font-medium">Futuras · Borradores</h3>
                <p className="text-muted-foreground text-sm">
                  Los borradores no tienen número ni se consideran facturas emitidas.
                </p>
              </div>
              {data.drafts.length ? (
                <ul className="divide-border divide-y rounded-lg border">
                  {data.drafts.map((draft) => {
                    const dueDate = draftDueDates[draft.id] ?? draft.due_date ?? ''
                    const disabled = busyDraft !== null || !canWrite || !dueDate
                    return (
                      <li key={draft.id} className="space-y-3 p-3 text-sm">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-medium">{draft.concept}</p>
                            <p className="text-muted-foreground">
                              Borrador · sin número de factura
                            </p>
                          </div>
                          <span className="font-medium tabular-nums">
                            {formatEuros(Number(draft.total_cents))}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-end gap-2">
                          <label className="grid gap-1 text-xs">
                            Vencimiento
                            <input
                              type="date"
                              min={todayInMadrid()}
                              value={dueDate}
                              disabled={busyDraft !== null}
                              onChange={(event) =>
                                setDraftDueDates((previous) => ({
                                  ...previous,
                                  [draft.id]: event.target.value,
                                }))
                              }
                              className="border-input bg-background min-h-9 rounded-md border px-2 text-sm"
                            />
                          </label>
                          <Button
                            size="sm"
                            isDisabled={disabled || !clientEmail}
                            onPress={() => void issueAndDeliver(draft, 'email')}
                          >
                            {busyDraft === draft.id ? 'Emitiendo…' : 'Emitir y enviar por email'}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            isDisabled={disabled || !clientPhone}
                            onPress={() => void issueAndDeliver(draft, 'whatsapp')}
                          >
                            {busyDraft === draft.id ? 'Emitiendo…' : 'Emitir y abrir WhatsApp'}
                          </Button>
                        </div>
                        {!dueDate ? (
                          <p className="text-muted-foreground text-xs">
                            Elige un vencimiento para poder emitir y enviar el borrador.
                          </p>
                        ) : null}
                        {!clientEmail || !clientPhone ? (
                          <p className="text-muted-foreground text-xs">
                            {[
                              !clientEmail ? 'Falta el email del cliente' : '',
                              !clientPhone ? 'falta su teléfono para WhatsApp' : '',
                            ]
                              .filter(Boolean)
                              .join(' y ')}
                            .
                          </p>
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="text-muted-foreground text-sm">No hay borradores de factura.</p>
              )}
              {milestones.length ? (
                <div className="space-y-2 pt-2">
                  <h4 className="text-sm font-medium">Preparar factura de un hito</h4>
                  {milestones.map((milestone) => {
                    const draft = draftByMilestone.get(milestone.id)
                    const alreadyIssued = invoicedMilestones.has(milestone.id)
                    return (
                      <div
                        key={milestone.id}
                        className="flex flex-wrap items-center justify-between gap-2 text-sm"
                      >
                        <span>
                          {milestone.label} · {formatEuros(milestone.amountCents)}
                        </span>
                        {draft ? (
                          <Badge variant="neutral">Borrador preparado</Badge>
                        ) : alreadyIssued ? (
                          <Badge variant={statusVariant('issued')}>Ya emitida</Badge>
                        ) : canWrite ? (
                          <Button
                            size="sm"
                            variant="outline"
                            isDisabled={busyMilestone !== null || milestone.amountCents <= 0}
                            onPress={() => void createDraft(milestone.id)}
                          >
                            {busyMilestone === milestone.id ? 'Creando…' : 'Crear borrador'}
                          </Button>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              ) : null}
              {data.extras?.length ? (
                <div className="space-y-2 pt-2">
                  <h4 className="text-sm font-medium">Extras aprobados</h4>
                  {(data.extras ?? []).map((extra) => {
                    const draft = data.drafts.find(
                      (item) => item.source === 'work_extra' && item.origin_id === extra.id,
                    )
                    const alreadyIssued = issuedExtras.has(extra.id)
                    return (
                      <div
                        key={extra.id}
                        className="flex flex-wrap items-center justify-between gap-2 text-sm"
                      >
                        <span>{extra.description}</span>
                        {draft ? (
                          <Badge variant="neutral">Borrador preparado</Badge>
                        ) : alreadyIssued ? (
                          <Badge variant={statusVariant('issued')}>Ya emitida</Badge>
                        ) : canWrite ? (
                          <Button
                            size="sm"
                            variant="outline"
                            isDisabled={busyOrigin !== null}
                            onPress={() => void createOriginDraft('work_extra', extra.id)}
                          >
                            {busyOrigin === extra.id ? 'Creando…' : 'Crear borrador'}
                          </Button>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              ) : null}
              {data.periods?.length ? (
                <div className="space-y-2 pt-2">
                  <h4 className="text-sm font-medium">Periodos del contrato</h4>
                  {(data.periods ?? []).map((period) => {
                    const draft = data.drafts.find(
                      (item) => item.source === 'contract_period' && item.origin_id === period.id,
                    )
                    const alreadyIssued = issuedPeriods.has(period.id)
                    const grossCents = period.net_cents
                      ? Math.round((period.net_cents * (100 + period.vat_rate)) / 100)
                      : 0
                    return (
                      <div
                        key={period.id}
                        className="flex flex-wrap items-center justify-between gap-2 text-sm"
                      >
                        <span>
                          Periodo {period.cycle_index + 1} · {dateLabel(period.period_start_on)}–
                          {dateLabel(period.period_end_on)}
                          {period.net_cents !== null
                            ? ` · ${formatEuros(grossCents)}`
                            : ' · Importe pendiente de revisión'}
                        </span>
                        {draft ? (
                          <Badge variant="neutral">Borrador preparado</Badge>
                        ) : alreadyIssued ? (
                          <Badge variant={statusVariant('issued')}>Ya emitida</Badge>
                        ) : canWrite && period.pricing_status === 'priced' ? (
                          <Button
                            size="sm"
                            variant="outline"
                            isDisabled={busyOrigin !== null}
                            onPress={() => void createOriginDraft('contract_period', period.id)}
                          >
                            {busyOrigin === period.id ? 'Creando…' : 'Crear borrador'}
                          </Button>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              ) : null}
              <Link to="/facturas" className="text-primary inline-block text-sm underline">
                Revisar y emitir borradores
              </Link>
            </section>
          </>
        ) : null}
      </CardContent>
    </Card>
  )
}
