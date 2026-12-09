import { Button, Card, CardContent, CardHeader, CardTitle, toast } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'

import { invoiceDraftsQueryKey } from '@/features/invoices/application/invoice-draft-actions'
import { formatEuros, parseEuros } from '@/shared/domain/money'
import { fieldIcons } from '@/shared/ui/field-icons'
import { TextareaField, TextField } from '@/shared/ui/form'
import { FormDialog } from '@/shared/ui/form-dialog'
import { EmptyPanel } from '@/shared/ui/page-states'

import {
  createContractPeriodInvoiceDraft,
  generateContractBillingPeriods,
  listContractBillingPeriods,
  listOpenContractBillingJobErrors,
  valueContractBillingPeriod,
} from '../application/contract-billing-actions'

export function ContractBillingPanel({
  tenantId,
  contractId,
  canGenerate,
  timezone,
  priceCents,
}: {
  tenantId: string
  contractId: string
  canGenerate: boolean
  timezone: string
  priceCents: number
}) {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(0)
  const [busy, setBusy] = useState(false)
  const [valuingId, setValuingId] = useState<string | null>(null)
  const [valuationAmount, setValuationAmount] = useState('')
  const [valuationReason, setValuationReason] = useState('')
  const [valuationTouched, setValuationTouched] = useState(false)
  const queryKey = ['contract-billing-periods', tenantId, contractId]
  const query = useQuery({
    queryKey: [...queryKey, page],
    queryFn: () => listContractBillingPeriods(tenantId, contractId, page),
  })
  const errors = useQuery({
    queryKey: ['contract-billing-errors', tenantId, contractId],
    queryFn: () => listOpenContractBillingJobErrors(tenantId, contractId),
  })
  const valuingPeriod = query.data?.periods.find((period) => period.id === valuingId)
  const valuationValid =
    valuationReason.trim() !== '' &&
    /^\d+(?:[.,]\d{1,2})?$/.test(valuationAmount.trim()) &&
    Number.isSafeInteger(parseEuros(valuationAmount)) &&
    parseEuros(valuationAmount) >= 0 &&
    parseEuros(valuationAmount) <= priceCents

  async function generate() {
    if (busy || !canGenerate) return
    setBusy(true)
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: timezone,
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).formatToParts(new Date())
      const part = (type: string) => parts.find((item) => item.type === type)?.value ?? ''
      const today = `${part('year')}-${part('month')}-${part('day')}`
      const count = await generateContractBillingPeriods(tenantId, contractId, today)
      setPage(0)
      await queryClient.invalidateQueries({ queryKey })
      await queryClient.invalidateQueries({
        queryKey: ['contract-billing-errors', tenantId, contractId],
      })
      toast.success(`${count} periodos nuevos registrados`)
    } catch (error) {
      toast.error('No se pudieron generar los periodos', {
        description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
      })
    } finally {
      setBusy(false)
    }
  }

  async function valuePeriod(periodId: string) {
    const netCents = parseEuros(valuationAmount)
    if (
      busy ||
      !/^\d+(?:[.,]\d{1,2})?$/.test(valuationAmount.trim()) ||
      !Number.isSafeInteger(netCents) ||
      netCents < 0 ||
      netCents > priceCents ||
      !valuationReason.trim()
    )
      return
    setBusy(true)
    try {
      await valueContractBillingPeriod(tenantId, periodId, netCents, valuationReason.trim())
      setValuingId(null)
      setValuationAmount('')
      setValuationReason('')
      await queryClient.invalidateQueries({ queryKey })
      toast.success('Periodo valorado')
    } catch (error) {
      toast.error('No se pudo valorar el periodo', {
        description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
      })
    } finally {
      setBusy(false)
    }
  }

  async function prepareDraft(periodId: string) {
    if (busy) return
    setBusy(true)
    try {
      await createContractPeriodInvoiceDraft(tenantId, periodId)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey }),
        queryClient.invalidateQueries({
          queryKey: invoiceDraftsQueryKey('contract_period', tenantId),
        }),
      ])
      toast.success('Borrador preparado; revísalo en Facturas')
    } catch (error) {
      toast.error('No se pudo preparar el borrador', {
        description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Periodos facturables</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="text-muted-foreground">
          Cada día se preparan periodos completos y borradores con precio validado. El precio y el
          IVA quedan fijados en cada periodo. Las cuotas parciales o afectadas por pausas requieren
          valoración de oficina. La factura se revisa y emite en Facturas.
        </p>
        {canGenerate ? (
          <Button onPress={() => void generate()} isDisabled={busy}>
            Generar periodos completos
          </Button>
        ) : null}
        {query.isPending ? <output>Cargando periodos…</output> : null}
        {query.isError ? <p role="alert">{query.error.message}</p> : null}
        {errors.isError ? (
          <p role="alert">No se pudieron cargar los avisos de generación.</p>
        ) : null}
        {errors.data?.length ? (
          <div
            role="alert"
            className="border-warning/40 bg-warning/5 space-y-2 rounded-lg border p-3"
          >
            <p className="font-medium">La preparación automática necesita revisión</p>
            <ul className="list-inside list-disc">
              {errors.data.map((error) => (
                <li key={error.id}>
                  {error.message} · {error.occurrences} intentos
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {query.data ? (
          <>
            {query.data.periods.length ? (
              <ul className="divide-y rounded-lg border">
                {query.data.periods.map((period) => {
                  const netCents =
                    period.pricing_status === 'priced'
                      ? period.net_cents
                      : period.valuation?.net_cents
                  return (
                    <li key={period.id} className="space-y-3 p-3">
                      <div className="flex flex-wrap justify-between gap-2">
                        <span>
                          {period.period_start_on} → {period.period_end_on}
                        </span>
                        <span className="font-medium">
                          {netCents !== null && netCents !== undefined
                            ? `${formatEuros(netCents)} sin IVA · ${period.vat_rate}% IVA`
                            : `Valoración pendiente · ${period.review_reason ?? 'Revisión requerida'}`}
                        </span>
                      </div>
                      {period.invoice_draft_id ? (
                        <Link to="/facturas" className="text-primary underline">
                          Ver borrador o factura
                        </Link>
                      ) : netCents !== null && netCents !== undefined && netCents > 0 ? (
                        <Button
                          size="sm"
                          variant="outline"
                          isDisabled={busy}
                          onPress={() => void prepareDraft(period.id)}
                        >
                          Preparar borrador
                        </Button>
                      ) : null}
                      {period.pricing_status === 'requires_review' && !period.valuation ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onPress={() => {
                            setValuingId(period.id)
                            setValuationAmount('')
                            setValuationReason('')
                            setValuationTouched(false)
                          }}
                        >
                          Valorar periodo
                        </Button>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            ) : (
              <EmptyPanel
                icon={fieldIcons.calendar}
                title={
                  page > 0 ? 'No hay periodos en esta página' : 'Aún no hay periodos facturables'
                }
                description={
                  page > 0
                    ? 'Vuelve a la primera página para consultar los periodos disponibles.'
                    : 'Cuando haya periodos generados, podrás revisar aquí los importes y preparar sus borradores de factura.'
                }
              >
                {page > 0 ? (
                  <Button variant="outline" onPress={() => setPage(0)}>
                    Volver a la primera página
                  </Button>
                ) : null}
              </EmptyPanel>
            )}
            {query.data.count > 0 ? (
              <div className="flex items-center gap-3">
                <Button
                  variant="outline"
                  size="sm"
                  onPress={() => setPage(page - 1)}
                  isDisabled={page === 0}
                >
                  Anterior
                </Button>
                <span>Página {page + 1}</span>
                <Button
                  variant="outline"
                  size="sm"
                  onPress={() => setPage(page + 1)}
                  isDisabled={(page + 1) * query.data.pageSize >= query.data.count}
                >
                  Siguiente
                </Button>
              </div>
            ) : null}
          </>
        ) : null}
        <FormDialog
          open={valuingId !== null}
          onOpenChange={(open) => {
            if (!open) {
              setValuingId(null)
              setValuationAmount('')
              setValuationReason('')
              setValuationTouched(false)
            }
          }}
          title="Valorar periodo"
          {...(valuingPeriod
            ? {
                description: `Valora este periodo entre 0 € y ${formatEuros(priceCents)} sin IVA.${valuingPeriod.review_reason ? ` ${valuingPeriod.review_reason}` : ''}`,
              }
            : {})}
          submitLabel={busy ? 'Guardando…' : 'Guardar valoración'}
          submitDisabled={busy || !valuationValid}
          isSubmitting={busy}
          isDirty={valuationAmount !== '' || valuationReason !== ''}
          onSubmit={() => {
            if (valuingId) void valuePeriod(valuingId)
          }}
        >
          <TextField
            label="Importe sin IVA, €"
            value={valuationAmount}
            onChange={setValuationAmount}
            onBlur={() => setValuationTouched(true)}
            placeholder="0,00"
            inputMode="numeric"
            error={
              valuationTouched && !/^\d+(?:[.,]\d{1,2})?$/.test(valuationAmount.trim())
                ? 'Indica un importe válido, por ejemplo 120,00.'
                : valuationTouched && parseEuros(valuationAmount) > priceCents
                  ? `El importe no puede superar ${formatEuros(priceCents)} sin IVA.`
                  : undefined
            }
          />
          <TextareaField
            label="Motivo de la valoración"
            value={valuationReason}
            onChange={setValuationReason}
            placeholder="Explica por qué este periodo necesita valoración"
            maxLength={2000}
            className="sm:col-span-2"
            error={
              valuationTouched && !valuationReason.trim()
                ? 'Indica el motivo de la valoración.'
                : undefined
            }
          />
        </FormDialog>
      </CardContent>
    </Card>
  )
}
