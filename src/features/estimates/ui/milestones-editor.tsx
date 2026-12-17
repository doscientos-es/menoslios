import { Button, buttonVariants, Checkbox, Input, toast } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'

import { can, useSession } from '@/features/auth'
import {
  createMilestoneInvoiceDraft,
  invoiceDraftsQueryKey,
  listOpenMilestoneDraftsForEstimate,
} from '@/features/invoices/application/invoice-draft-actions'
import { invoicesOnAcceptance, type MilestoneAmount } from '@/shared/domain/estimate'
import { formLimits } from '@/shared/domain/form-limits'
import { formatEuros } from '@/shared/domain/money'
import type { Estimate, LedgerEntry, Milestone } from '@/shared/domain/types'
import { useActionLock } from '@/shared/lib/use-action-lock'
import { newId, useTenantData } from '@/shared/store/store'

import { registerMilestonePayment } from '../application/estimate-actions'
import { useEstimateDraft, usePatchEstimate } from './estimate-draft-context'

type Props = {
  estimate: Estimate
  amounts: MilestoneAmount[]
  percentSum: number
  paidCents: number
  totalCents: number
  ledger: LedgerEntry[]
  readOnly?: boolean
  accepted?: boolean
  canCreateProforma?: boolean
}

export function MilestonesEditor({
  estimate,
  amounts,
  percentSum,
  paidCents,
  totalCents,
  ledger,
  readOnly = false,
  accepted = false,
  canCreateProforma = false,
}: Props) {
  const patchEstimate = usePatchEstimate()
  const creation = useEstimateDraft()
  const session = useSession()
  const { invoices } = useTenantData()
  const queryClient = useQueryClient()
  const [creatingDraftId, setCreatingDraftId] = useState<string | null>(null)

  // The publication keeps the snapshot's original 'sent' status. The live
  // estimate determines eligibility; amounts still come from that snapshot.
  const canPrepareInvoice = accepted && can(session?.role, 'invoices:write')
  const hasBillableMilestones = canPrepareInvoice && amounts.some((m) => m.amountCents > 0)
  const advisoryKey = ['estimate-milestone-drafts', estimate.tenantId, estimate.id] as const
  const drafts = useQuery({
    queryKey: advisoryKey,
    queryFn: () => listOpenMilestoneDraftsForEstimate(estimate.tenantId, estimate.id),
    enabled: hasBillableMilestones,
  })
  const actionLock = useActionLock()

  async function prepareInvoiceDraft(milestoneId: string) {
    if (!canPrepareInvoice || !actionLock.acquire()) return
    setCreatingDraftId(milestoneId)
    try {
      await createMilestoneInvoiceDraft({
        tenantId: estimate.tenantId,
        estimateId: estimate.id,
        milestoneId,
      })
      queryClient.setQueryData<string[]>(advisoryKey, (previous) => [
        ...new Set([...(previous ?? []), milestoneId]),
      ])
      void queryClient.invalidateQueries({
        queryKey: invoiceDraftsQueryKey('milestone', estimate.tenantId),
      })
      toast.success('Borrador creado. Revísalo antes de emitir la factura.')
    } catch (error) {
      toast.error('No se pudo preparar el borrador', {
        description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
      })
    } finally {
      actionLock.release()
      setCreatingDraftId(null)
    }
  }

  function setMilestones(milestones: Milestone[]) {
    if (readOnly) return
    if (
      milestones.some(
        (milestone) =>
          milestone.label.trim().length < 1 ||
          milestone.label.length > formLimits.milestoneLabel ||
          (milestone.description?.length ?? 0) > formLimits.milestoneDescription ||
          !Number.isFinite(milestone.percent) ||
          milestone.percent < 0 ||
          milestone.percent > 100,
      )
    )
      return
    try {
      patchEstimate(estimate.id, { milestones })
    } catch (error) {
      toast.error('No se pudo modificar el hito', {
        description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
      })
    }
  }

  function update(id: string, patch: Partial<Milestone>) {
    setMilestones(estimate.milestones.map((m) => (m.id === id ? { ...m, ...patch } : m)))
  }

  function add() {
    const remaining = Math.max(0, 100 - percentSum)
    setMilestones([
      ...estimate.milestones,
      {
        id: newId(),
        label: `Hito ${estimate.milestones.length + 1}`,
        description: '',
        percent: remaining,
      },
    ])
  }

  function applyPaymentSplit(percentages: number[]) {
    setMilestones(
      percentages.map((percent, index) => ({
        ...(estimate.milestones[index] ?? {
          id: newId(),
          label: `Pago ${index + 1}`,
          description: '',
        }),
        percent,
      })),
    )
  }

  function distributeEvenly() {
    const count = estimate.milestones.length
    if (count === 0) return
    const base = Math.floor((100 / count) * 100) / 100
    setMilestones(
      estimate.milestones.map((m, index) => ({
        ...m,
        percent: index === count - 1 ? Math.round((100 - base * (count - 1)) * 100) / 100 : base,
      })),
    )
  }

  const balanced = Math.abs(percentSum - 100) < 0.001
  const hasActivity =
    ledger.some((entry) => entry.estimateId === estimate.id) ||
    invoices.some((invoice) => invoice.estimateId === estimate.id)

  return (
    <div className="space-y-3">
      {hasBillableMilestones && drafts.isPending ? (
        <output className="text-muted-foreground text-sm">Comprobando borradores…</output>
      ) : null}
      {hasBillableMilestones && drafts.isError && !drafts.data ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          No se pudo comprobar si ya hay borradores.
          <Button
            variant="outline"
            size="sm"
            className="min-h-11"
            onPress={() => void drafts.refetch()}
          >
            Reintentar
          </Button>
        </div>
      ) : null}
      <p className="text-muted-foreground text-sm">
        Al aceptar el presupuesto se emiten automáticamente los pagos marcados para la aceptación.
        Los demás quedan preparados en Facturas → Borradores.
      </p>
      {!readOnly ? (
        <div className="space-y-2">
          <p className="text-sm font-medium">Cómo se paga</p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              isDisabled={hasActivity}
              onPress={() => applyPaymentSplit([100])}
            >
              Un pago · 100 %
            </Button>
            <Button
              size="sm"
              variant="outline"
              isDisabled={hasActivity}
              onPress={() => applyPaymentSplit([50, 50])}
            >
              Dos pagos · 50 / 50
            </Button>
          </div>
          <p className="text-muted-foreground text-xs">
            O personaliza los plazos y porcentajes. Al elegir un reparto se eliminan los plazos
            sobrantes.
          </p>
        </div>
      ) : null}
      {amounts.length > 0 ? (
        <div className="space-y-3">
          {amounts.map((m) => {
            const registered = ledger.some(
              (l) => l.estimateId === estimate.id && l.milestoneId === m.id,
            )
            const invoice = invoices.find(
              (i) => i.estimateId === estimate.id && i.milestoneId === m.id,
            )
            const invoiced = invoice !== undefined
            const hasDraft = drafts.data?.includes(m.id)
            return (
              <div key={m.id} className="border-border bg-card overflow-hidden rounded-lg border">
                <div className="grid gap-3 p-4 sm:grid-cols-[1fr_6rem_9rem]">
                  <div className="space-y-2">
                    {readOnly ? (
                      <p className="font-medium">{m.label}</p>
                    ) : (
                      <Input
                        aria-label="Concepto del hito"
                        maxLength={formLimits.milestoneLabel}
                        placeholder="Ej. Señal a la aceptación"
                        className="font-medium"
                        value={m.label}
                        onChange={(event) => update(m.id, { label: event.target.value })}
                      />
                    )}
                    {readOnly ? (
                      m.description ? (
                        <p className="text-muted-foreground text-sm">{m.description}</p>
                      ) : null
                    ) : (
                      <Input
                        aria-label="Descripción del hito"
                        maxLength={formLimits.milestoneDescription}
                        placeholder="Descripción opcional (qué se entrega o cuándo se cobra)"
                        value={m.description ?? ''}
                        onChange={(event) => update(m.id, { description: event.target.value })}
                      />
                    )}
                  </div>
                  <div className="text-muted-foreground flex flex-col gap-1 text-xs">
                    Porcentaje
                    {readOnly ? (
                      <span className="text-foreground text-sm tabular-nums">{m.percent}%</span>
                    ) : (
                      <Input
                        aria-label="Porcentaje"
                        type="number"
                        inputMode="decimal"
                        min={0}
                        max={100}
                        step="0.01"
                        className="text-right tabular-nums"
                        value={m.percent}
                        onChange={(event) =>
                          update(m.id, {
                            percent:
                              Math.round(
                                Math.min(100, Math.max(0, Number(event.target.value) || 0)) * 100,
                              ) / 100,
                          })
                        }
                      />
                    )}
                  </div>
                  <div className="text-muted-foreground flex flex-col gap-1 text-xs sm:items-end">
                    Importe con IVA
                    <span className="text-foreground text-lg font-semibold tabular-nums">
                      {formatEuros(m.amountCents)}
                    </span>
                  </div>
                </div>
                <div className="border-border bg-surface-subtle flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2">
                  <p className="text-muted-foreground text-xs">
                    {registered
                      ? 'Cobrado'
                      : invoiced
                        ? 'Facturado, pendiente de cobro'
                        : hasDraft
                          ? 'Borrador de factura'
                          : 'Sin facturar'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {readOnly ? (
                      <span className="text-muted-foreground text-xs">
                        {invoicesOnAcceptance(m)
                          ? 'Se factura al aceptar'
                          : 'Se prepara como borrador'}
                      </span>
                    ) : (
                      <Checkbox
                        isSelected={invoicesOnAcceptance(m)}
                        isDisabled={hasActivity}
                        onChange={(invoiceOnAcceptance) => update(m.id, { invoiceOnAcceptance })}
                      >
                        Facturar al aceptar · {m.label}
                      </Checkbox>
                    )}
                    {invoice ? (
                      <Link
                        to="/facturas/$invoiceId"
                        params={{ invoiceId: invoice.id }}
                        className={buttonVariants({ size: 'sm', className: 'min-h-11' })}
                      >
                        Ver factura {invoice.number}
                      </Link>
                    ) : hasDraft ? (
                      <Link
                        to="/facturas"
                        search={{ tab: 'borradores' }}
                        className={buttonVariants({ size: 'sm', className: 'min-h-11' })}
                      >
                        Ver en borradores
                      </Link>
                    ) : canPrepareInvoice && drafts.data && m.amountCents > 0 ? (
                      <Button
                        size="sm"
                        className="min-h-11"
                        isDisabled={Boolean(creatingDraftId)}
                        onPress={() => void prepareInvoiceDraft(m.id)}
                      >
                        {creatingDraftId === m.id
                          ? 'Creando borrador…'
                          : 'Crear borrador de factura'}
                      </Button>
                    ) : null}
                    {canCreateProforma &&
                    can(session?.role, 'invoices:write') &&
                    !invoiced &&
                    m.amountCents > 0 ? (
                      <Link
                        to="/facturas"
                        search={{
                          tab: 'proformas',
                          proforma: 'nueva',
                          presupuestoProforma: estimate.id,
                          plazoProforma: m.id,
                        }}
                        className={buttonVariants({
                          size: 'sm',
                          variant: 'outline',
                          className: 'min-h-11',
                        })}
                      >
                        Crear proforma del plazo
                      </Link>
                    ) : null}
                    {!creation &&
                    !registered &&
                    m.amountCents > 0 &&
                    can(session?.role, 'ledger:write') ? (
                      <Button
                        size="sm"
                        className="min-h-11"
                        variant="outline"
                        onPress={() => registerMilestonePayment(estimate, m, m.amountCents)}
                      >
                        Registrar cobro
                      </Button>
                    ) : null}
                    {!readOnly ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive"
                        isDisabled={registered || invoiced}
                        onPress={() =>
                          setMilestones(estimate.milestones.filter((x) => x.id !== m.id))
                        }
                      >
                        Quitar
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <p className="text-muted-foreground text-sm">Aún no hay hitos de pago. Añade el primero.</p>
      )}

      <div className="border-border bg-surface-subtle flex flex-col gap-2 rounded-lg border border-dashed p-3 sm:flex-row sm:items-center sm:justify-between">
        <p className={balanced ? 'text-muted-foreground text-xs' : 'text-destructive text-xs'}>
          Suma de hitos: {percentSum}% {balanced ? '' : '(debe sumar 100%)'} · Cobrado:{' '}
          {formatEuros(paidCents)} de {formatEuros(totalCents)}
        </p>
        {!readOnly ? (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="ghost"
              isDisabled={amounts.length === 0}
              onPress={distributeEvenly}
            >
              Repartir a partes iguales
            </Button>
            <Button size="sm" variant="outline" onPress={add}>
              Añadir hito
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  )
}
