import { Button, buttonVariants, toast } from '@doscientos/ui'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useRef, useState, type FormEvent } from 'react'

import { loadPublishedEstimate } from '@/features/estimates/application/estimate-publication-actions'
import { centsToInput } from '@/shared/domain/money'
import type { Client, Estimate, Tenant } from '@/shared/domain/types'
import { todayInMadrid } from '@/shared/lib/date-range'
import { useActionLock } from '@/shared/lib/use-action-lock'
import { ContentError, ContentLoading } from '@/shared/ui/content-states'
import { SelectField, TextareaField, TextField } from '@/shared/ui/form'

import { prepareProforma } from '../application/proforma-actions'
import { parseProformaDraft, proformaEstimateDefaults, proformaLimits } from '../domain/proforma'

type Props = {
  tenant: Tenant
  clients: Client[]
  estimateId?: string | undefined
  milestoneId?: string | undefined
  onSaved: (id: string) => void
}

export function ProformaCreate(props: Props) {
  const { tenant, estimateId } = props
  const publication = useQuery({
    queryKey: ['estimate-publication', tenant.id, estimateId],
    queryFn: () => loadPublishedEstimate(tenant.id, estimateId ?? ''),
    enabled: Boolean(estimateId),
  })
  if (!estimateId) return <ProformaForm {...props} />
  if (publication.isPending) return <ContentLoading label="Cargando presupuesto…" />
  if (publication.isError)
    return <ContentError title="No se pudo cargar el presupuesto." onRetry={publication.refetch} />
  return <ProformaForm {...props} estimate={publication.data.estimate} />
}

function ProformaForm({
  tenant,
  clients,
  estimate,
  milestoneId,
  onSaved,
}: Props & { estimate?: Estimate }) {
  const defaults = estimate ? proformaEstimateDefaults(estimate, milestoneId) : undefined
  const [clientId, setClientId] = useState(estimate?.clientId ?? '')
  const [concept, setConcept] = useState(defaults?.concept ?? '')
  const [amount, setAmount] = useState(defaults ? centsToInput(defaults.amount) : '')
  const [vat, setVat] = useState(String(defaults?.vat ?? tenant.defaultVatRate))
  const [validUntil, setValidUntil] = useState('')
  const [instructions, setInstructions] = useState('')
  const [customerReference, setCustomerReference] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pendingRequest = useRef<Parameters<typeof prepareProforma>[0] | null>(null)
  const [recovering, setRecovering] = useState(false)
  const lock = useActionLock()
  const today = todayInMadrid()
  const client = clients.find((item) => item.id === clientId)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (defaults === null || !lock.acquire()) return
    setError('')
    try {
      if (!pendingRequest.current) {
        const parsed = parseProformaDraft(
          { clientId, concept, amount, vat, validUntil, instructions, customerReference },
          today,
        )
        if (!parsed.success) {
          setError(parsed.error.issues[0]?.message ?? 'Revisa los datos de la proforma.')
          return
        }
        pendingRequest.current = {
          ...parsed.data,
          tenantId: tenant.id,
          operationId: crypto.randomUUID(),
          ...(estimate ? { estimateId: estimate.id } : {}),
          ...(milestoneId ? { milestoneId } : {}),
        }
      }
      setBusy(true)
      const id = await prepareProforma(pendingRequest.current)
      toast.success('Proforma preparada')
      onSaved(id)
    } catch (cause) {
      if (
        cause &&
        typeof cause === 'object' &&
        'code' in cause &&
        cause.code === '22023' &&
        'message' in cause
      ) {
        // A validation error is a definite rejection; no proforma was prepared.
        pendingRequest.current = null
        setRecovering(false)
        setError(String(cause.message))
      } else {
        setRecovering(true)
        setError(
          'No se pudo confirmar el guardado. Comprueba el resultado antes de cambiar los datos.',
        )
      }
    } finally {
      lock.release()
      setBusy(false)
    }
  }

  return (
    <section
      aria-label="Nueva proforma"
      className="bg-card @container max-w-3xl space-y-5 rounded-lg border p-4 sm:p-6"
    >
      <div>
        <h2 className="text-base font-semibold">Nueva proforma</h2>
        <p className="text-muted-foreground text-sm">
          Preparar el documento no emite una factura ni registra un cobro.
        </p>
      </div>
      {defaults === null ? (
        <p role="alert">El plazo seleccionado ya no está disponible en el presupuesto publicado.</p>
      ) : (
        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          <fieldset disabled={busy || recovering} className="min-w-0 space-y-4">
            {estimate ? (
              <p className="text-sm">
                <strong>{estimate.number}</strong> · {client?.name ?? estimate.title}
              </p>
            ) : (
              <SelectField
                label="Cliente"
                isDisabled={busy || recovering}
                value={clientId}
                onChange={setClientId}
                placeholder="Selecciona un cliente"
                options={clients
                  .filter((item) => !item.archivedAt)
                  .map((item) => ({ value: item.id, label: item.name }))}
              />
            )}
            <TextField
              label="Concepto"
              value={concept}
              onChange={setConcept}
              placeholder="Ej. Anticipo para la instalación"
              required
              maxLength={proformaLimits.concept}
            />
            <div className="grid gap-4 border-y py-4 @min-[34rem]:grid-cols-3">
              <TextField
                label="Total con IVA (€)"
                value={amount}
                onChange={setAmount}
                placeholder="0,00"
                inputMode="decimal"
                required
              />
              <TextField
                label="IVA (%)"
                value={vat}
                onChange={setVat}
                placeholder="21"
                inputMode="decimal"
                required
              />
              <TextField
                label="Válida hasta"
                type="date"
                value={validUntil}
                onChange={setValidUntil}
                min={today}
                placeholder=""
              />
            </div>
            <TextField
              label="Referencia del cliente"
              value={customerReference}
              onChange={setCustomerReference}
              placeholder="Ej. número de pedido"
              maxLength={proformaLimits.reference}
            />
            <TextareaField
              label="Instrucciones de pago"
              value={instructions}
              onChange={setInstructions}
              placeholder="Opcional. Ej. transferencia, indicando la referencia de la proforma."
              maxLength={proformaLimits.instructions}
            />
            {tenant.iban ? (
              <Button
                size="sm"
                variant="outline"
                type="button"
                isDisabled={busy || recovering}
                onPress={() =>
                  setInstructions(
                    `Transferencia a ${tenant.iban}. Indica el número de proforma como referencia.`,
                  )
                }
              >
                Usar cuenta de la empresa
              </Button>
            ) : null}
          </fieldset>
          <p className="text-muted-foreground text-sm">
            Al guardarla se asigna una referencia y se conserva esa versión. Si cambian los datos,
            puedes anularla y preparar otra.
          </p>
          {error ? (
            <p role="alert" className="text-destructive bg-destructive/5 rounded-md p-3 text-sm">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2 border-t pt-4">
            <Button type="submit" isDisabled={busy}>
              {busy ? 'Guardando…' : recovering ? 'Comprobar guardado' : 'Guardar proforma'}
            </Button>
            <Link
              to="/facturas"
              search={{ tab: 'proformas' }}
              className={buttonVariants({ variant: 'outline' })}
            >
              {recovering ? 'Volver a proformas' : 'Cancelar'}
            </Link>
          </div>
        </form>
      )}
    </section>
  )
}
