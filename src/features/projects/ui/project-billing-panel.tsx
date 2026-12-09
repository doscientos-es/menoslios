import { Badge, Button, Card, CardContent, CardHeader, CardTitle, toast } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'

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
  invoiceDraftsQueryKey,
} from '@/features/invoices/application/invoice-draft-actions'
import { estimateTotals, milestoneAmounts } from '@/shared/domain/estimate'
import { formatEuros } from '@/shared/domain/money'
import type { Estimate, Invoice } from '@/shared/domain/types'
import { todayInMadrid } from '@/shared/lib/date-range'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { invoiceFromRow } from '@/shared/store/supabase-mappers'
import { SelectField, TextField } from '@/shared/ui/form'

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
  const queryClient = useQueryClient()
  const [busyMilestone, setBusyMilestone] = useState<string | null>(null)
  const [busyInvoice, setBusyInvoice] = useState<string | null>(null)
  const [busyOrigin, setBusyOrigin] = useState<string | null>(null)
  const [paymentDate, setPaymentDate] = useState(todayInMadrid())
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('transfer')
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

  async function registerFullPayment(invoice: Invoice) {
    const due = invoiceOutstandingCents(invoice)
    if (!canWrite || due <= 0 || busyInvoice) return
    setBusyInvoice(invoice.id)
    const result = await registerInvoicePayment(invoice.id, due, paymentMethod, paymentDate)
    setBusyInvoice(null)
    if (!result.ok) {
      toast.error('No se pudo registrar el cobro', {
        description: result.error,
      })
      return
    }
    toast.success('Cobro completo registrado')
    await refresh()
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
              {canWrite && data.invoices.some((invoice) => invoiceOutstandingCents(invoice) > 0) ? (
                <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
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
                  <p className="text-muted-foreground text-xs sm:col-span-3">
                    Se registrará el saldo pendiente completo de la factura seleccionada.
                  </p>
                </div>
              ) : null}
              {data.invoices.length === 0 ? (
                <p className="text-muted-foreground text-sm">Todavía no hay facturas emitidas.</p>
              ) : (
                <ul className="divide-border divide-y rounded-lg border">
                  {data.invoices.map((invoice) => {
                    const paid = invoice.status === 'paid'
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
                          <Badge variant={paid ? 'success' : 'info'}>
                            {paid ? 'Pagada' : 'Pendiente'}
                          </Badge>
                          {!paid && canWrite ? (
                            <Button
                              size="sm"
                              isDisabled={busyInvoice !== null}
                              onPress={() => void registerFullPayment(invoice)}
                            >
                              {busyInvoice === invoice.id
                                ? 'Registrando…'
                                : 'Registrar cobro completo'}
                            </Button>
                          ) : null}
                        </div>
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
                  {data.drafts.map((draft) => (
                    <li
                      key={draft.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                    >
                      <div>
                        <p className="font-medium">{draft.concept}</p>
                        <p className="text-muted-foreground">Vence {dateLabel(draft.due_date)}</p>
                      </div>
                      <span className="font-medium tabular-nums">
                        {formatEuros(Number(draft.total_cents))}
                      </span>
                    </li>
                  ))}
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
                          <Badge variant="success">Ya emitida</Badge>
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
                          <Badge variant="success">Ya emitida</Badge>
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
                          <Badge variant="success">Ya emitida</Badge>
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
