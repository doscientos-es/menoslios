import { Button, Card, CardContent } from '@doscientos/ui'
import { useEffect, useRef, useState } from 'react'

import { estimateTotals } from '@/shared/domain/estimate'
import { isEstimateSignature } from '@/shared/domain/estimate-signature'
import { formLimits } from '@/shared/domain/form-limits'
import { formatEuros } from '@/shared/domain/money'
import type { EstimateSignature } from '@/shared/domain/types'
import { todayInMadrid } from '@/shared/lib/date-range'
import { TextField } from '@/shared/ui/form'

import {
  loadPublicEstimate,
  requestPublicEstimateChanges,
  respondToPublicEstimate,
  type PublicEstimate,
  type PublicFiscalData,
  type PublicFiscalField,
  type PublicPendingInvoice,
} from '../application/public-estimate-actions'
import { EstimateDocument } from './estimate-document'
import { PublicEstimateSignature } from './public-estimate-signature'
import {
  PublicEstimateFiscalFields,
  fiscalDataForSigning,
} from './public-estimate-signature-fiscal'
import { useEstimatePrint } from './use-estimate-print'

const errorTexts: Record<string, string> = {
  not_found: 'Este enlace no es válido o el presupuesto ya no está disponible.',
  expired: 'Este presupuesto ha caducado. Pide a la empresa que te envíe uno actualizado.',
  already_responded: 'Este presupuesto ya fue respondido.',
  name_required: 'Escribe tu nombre completo para aceptar.',
  name_too_long: 'El nombre no puede superar 120 caracteres.',
  fiscal_data_invalid: 'Revisa los datos de facturación e inténtalo de nuevo.',
  fiscal_data_required: 'Completa los datos de facturación indicados para poder aceptar.',
  signature_required: 'Dibuja tu firma antes de aceptar el presupuesto.',
  signature_invalid: 'No se pudo validar la firma. Vuelve a dibujarla.',
  change_request_invalid: 'Escribe tu nombre y explica los cambios (entre 2 y 1000 caracteres).',
  change_request_pending:
    'La empresa ya tiene una solicitud de cambios pendiente para este presupuesto.',
}

/** Page the client opens from the emailed link: no account, the token in the URL is the credential. */
export function PublicEstimatePage({ token }: { token: string }) {
  return <PublicEstimateResponse key={token} token={token} />
}

function PublicEstimateResponse({ token }: { token: string }) {
  const { documentRef, print } = useEstimatePrint()
  const [state, setState] = useState<
    { loading: true } | { loading: false; data?: PublicEstimate; error?: string }
  >({
    loading: true,
  })
  const [name, setName] = useState('')
  const [signature, setSignature] = useState<EstimateSignature>([])
  const [fiscal, setFiscal] = useState<PublicFiscalData>({})
  const [updatedRequirements, setUpdatedRequirements] = useState<PublicFiscalField[]>()
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const [requestingChanges, setRequestingChanges] = useState(false)
  const [changeMessage, setChangeMessage] = useState('')
  const changeOperation = useRef<{ payload: string; id: string } | null>(null)

  useEffect(() => {
    let cancelled = false
    void loadPublicEstimate(token).then((result) => {
      if (cancelled) return
      setState(
        result.ok ? { loading: false, data: result.data } : { loading: false, error: result.error },
      )
    })
    return () => {
      cancelled = true
    }
  }, [token])

  useEffect(() => {
    const root = document.documentElement
    const alreadyScrollable = root.hasAttribute('data-public-estimate')
    root.setAttribute('data-public-estimate', '')
    return () => {
      if (!alreadyScrollable) root.removeAttribute('data-public-estimate')
    }
  }, [])

  const fiscalRequirements =
    updatedRequirements ?? (!state.loading ? state.data?.fiscalRequirements : undefined) ?? []
  const fiscalData = fiscalDataForSigning(fiscalRequirements, fiscal)

  async function respond(action: 'accept' | 'reject') {
    if (busy) return
    if (action === 'accept' && fiscalData === null) {
      setMessage(errorTexts.fiscal_data_required)
      return
    }
    if (action === 'accept' && !isEstimateSignature(signature)) {
      setMessage(errorTexts.signature_required)
      return
    }
    setBusy(true)
    setMessage(undefined)
    try {
      const result = await respondToPublicEstimate(
        token,
        action,
        name,
        action === 'accept' ? signature : undefined,
        action === 'accept' ? (fiscalData ?? undefined) : undefined,
      )
      if (result.ok) setState({ loading: false, data: result.data })
      else {
        if (result.error === 'fiscal_data_required' && result.fiscalRequirements?.length) {
          // Nothing has been saved yet; keep valid additions from this attempt for the retry.
          setUpdatedRequirements([
            ...new Set([...fiscalRequirements, ...result.fiscalRequirements]),
          ])
        }
        setMessage(
          errorTexts[result.error] ?? 'No se pudo registrar tu respuesta. Inténtalo de nuevo.',
        )
      }
    } catch {
      setMessage('No se pudo registrar tu respuesta. Inténtalo de nuevo.')
    } finally {
      setBusy(false)
    }
  }

  async function requestChanges() {
    const trimmedName = name.trim()
    const trimmedMessage = changeMessage.trim()
    if (trimmedName.length < 2 || trimmedName.length > formLimits.respondentName) {
      setMessage(
        trimmedName.length > formLimits.respondentName
          ? errorTexts.name_too_long
          : errorTexts.name_required,
      )
      return
    }
    if (trimmedMessage.length < 2 || trimmedMessage.length > 1000) {
      setMessage(errorTexts.change_request_invalid)
      return
    }
    const payload = JSON.stringify([trimmedName, trimmedMessage])
    if (changeOperation.current?.payload !== payload)
      changeOperation.current = { payload, id: crypto.randomUUID() }
    setBusy(true)
    setMessage(undefined)
    try {
      const result = await requestPublicEstimateChanges(
        token,
        trimmedName,
        trimmedMessage,
        changeOperation.current.id,
      )
      if (result.ok) {
        setState({ loading: false, data: result.data })
        setUpdatedRequirements(result.data.fiscalRequirements ?? fiscalRequirements)
        setRequestingChanges(false)
      } else
        setMessage(
          errorTexts[result.error] ?? 'No se pudo enviar la solicitud. Inténtalo de nuevo.',
        )
    } catch {
      setMessage('No se pudo enviar la solicitud. Puedes reintentar sin duplicarla.')
    } finally {
      setBusy(false)
    }
  }

  if (state.loading)
    return <p className="text-muted-foreground p-8 text-center text-sm">Cargando presupuesto…</p>
  if (!state.data) {
    return (
      <p className="mx-auto max-w-md p-8 text-center text-sm">
        {errorTexts[state.error ?? ''] ??
          'No pudimos cargar el presupuesto. Inténtalo de nuevo en unos minutos.'}
      </p>
    )
  }

  const { estimate, tenant, client, publicationSource } = state.data
  const expired = estimate.validUntil < todayInMadrid()
  // The server reports the review state on every read, so it survives reloads and other devices.
  const reviewPending = estimate.status === 'sent' && state.data.changeRequest === 'received'
  const totalCents = estimateTotals(estimate).totalCents

  return (
    <main className="public-estimate-portal bg-muted/30 min-h-screen space-y-6 px-4 py-6 sm:px-8 sm:py-10">
      <header className="border-border bg-card mx-auto flex w-full max-w-5xl flex-col gap-3 rounded-xl border p-5 sm:flex-row sm:items-end sm:justify-between sm:p-7">
        <div className="min-w-0 space-y-1">
          <p className="text-muted-foreground text-sm">Presupuesto de {tenant.name}</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{estimate.title}</h1>
          <p className="text-muted-foreground text-sm">
            Nº {estimate.number} · Válido hasta {estimate.validUntil}
          </p>
        </div>
        <p className="shrink-0 text-xl font-semibold tabular-nums sm:text-2xl">
          {formatEuros(totalCents)}
        </p>
      </header>
      {estimate.status === 'sent' && !expired && !reviewPending ? (
        <section
          aria-label="Resumen de la decisión"
          className="border-border bg-card mx-auto flex w-full max-w-5xl flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between print:hidden"
        >
          <p className="text-sm">
            <strong className="tabular-nums">{formatEuros(totalCents)}</strong> · válido hasta{' '}
            {estimate.validUntil}.{' '}
            {estimate.conversionDestination === 'contract'
              ? 'Al aceptar, la empresa recibirá tu firma y preparará el contrato de mantenimiento.'
              : 'Al aceptar, la empresa recibirá tu firma y acordaréis los pagos indicados en el presupuesto.'}{' '}
            Puedes revisar las partidas y condiciones antes de firmar.
          </p>
          <a
            href="#responder"
            className="bg-primary text-primary-foreground inline-flex min-h-11 shrink-0 items-center justify-center rounded-md px-4 text-sm font-medium"
          >
            Revisar y firmar
          </a>
        </section>
      ) : null}
      {publicationSource === 'migration' ? (
        <p className="border-warning/40 bg-warning/5 mx-auto max-w-5xl rounded-lg border p-3 text-sm">
          Esta copia se reconstruyó con los datos disponibles durante una migración. Solicita a la
          empresa el documento original si necesitas comprobar su contenido histórico.
        </p>
      ) : null}
      <EstimateDocument
        estimate={estimate}
        client={client}
        tenant={tenant}
        documentRef={documentRef}
        paginated={false}
      />
      <Card id="responder" className="mx-auto max-w-3xl scroll-mt-4 print:hidden">
        <CardContent className="space-y-4 pt-6">
          {reviewPending ? (
            <output className="bg-muted block rounded-lg p-3 text-sm">
              <strong>Cambios solicitados.</strong> La empresa está revisando tu petición. No hace
              falta que hagas nada más: cuando responda podrás aceptar o rechazar la versión
              actualizada desde este mismo enlace.
            </output>
          ) : null}
          {estimate.status === 'accepted' || estimate.status === 'rejected' ? (
            <p className="text-sm font-medium">
              {estimate.status === 'accepted' ? 'Presupuesto aceptado' : 'Presupuesto rechazado'}
              {estimate.respondedBy ? ` por ${estimate.respondedBy}` : ''}
              {estimate.respondedAt ? ` el ${estimate.respondedAt.slice(0, 10)}` : ''}. Gracias.
            </p>
          ) : reviewPending ? null : expired ? (
            <p className="text-sm">{errorTexts.expired}</p>
          ) : (
            <>
              <TextField
                label="Tu nombre completo"
                value={name}
                onChange={setName}
                placeholder="Nombre y apellidos"
                minLength={2}
                maxLength={formLimits.respondentName}
                helper="Obligatorio para aceptar · máximo 120 caracteres."
              />
              <PublicEstimateFiscalFields
                requirements={fiscalRequirements}
                values={fiscal}
                disabled={busy}
                onChange={(field, value) =>
                  setFiscal((current) => ({ ...current, [field]: value }))
                }
              />
              <div className="space-y-2">
                <p className="text-sm font-medium">Firma del cliente</p>
                <PublicEstimateSignature
                  value={signature}
                  onChange={setSignature}
                  disabled={busy || fiscalData === null}
                />
              </div>
              <label className="flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  className="border-border accent-primary mt-0.5 size-4 shrink-0 rounded"
                  checked={confirmed}
                  onChange={(event) => setConfirmed(event.currentTarget.checked)}
                />
                <span>He leído y acepto este presupuesto y sus condiciones.</span>
              </label>
              <p className="text-muted-foreground text-xs">
                Al aceptar se guardarán tu nombre, firma dibujada, fecha y referencia del
                presupuesto.
              </p>
              {message ? (
                <p role="alert" className="text-destructive text-sm">
                  {message}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button
                  isDisabled={
                    busy ||
                    fiscalData === null ||
                    name.trim().length < 2 ||
                    !confirmed ||
                    !isEstimateSignature(signature)
                  }
                  onPress={() => void respond('accept')}
                >
                  {busy ? 'Guardando…' : 'Firmar y aceptar presupuesto'}
                </Button>
                <Button variant="outline" isDisabled={busy} onPress={() => void respond('reject')}>
                  Rechazar
                </Button>
                <Button
                  variant="outline"
                  isDisabled={busy}
                  onPress={() => {
                    setRequestingChanges(true)
                    setMessage(undefined)
                  }}
                >
                  Pedir cambios
                </Button>
              </div>
              {requestingChanges ? (
                <div className="space-y-3 rounded-lg border p-3">
                  <label className="grid gap-1 text-sm font-medium">
                    ¿Qué habría que cambiar?
                    <textarea
                      value={changeMessage}
                      maxLength={1000}
                      rows={4}
                      disabled={busy}
                      className="border-input bg-background min-h-24 rounded-md border px-3 py-2 font-normal"
                      onChange={(event) => setChangeMessage(event.currentTarget.value)}
                    />
                  </label>
                  <p className="text-muted-foreground text-xs">
                    La solicitud no acepta ni rechaza el presupuesto. La empresa la revisará y podrá
                    enviarte una nueva versión.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      isDisabled={busy || name.trim().length < 2 || changeMessage.trim().length < 2}
                      onPress={() => void requestChanges()}
                    >
                      {busy ? 'Enviando…' : 'Enviar solicitud'}
                    </Button>
                    <Button
                      variant="outline"
                      isDisabled={busy}
                      onPress={() => setRequestingChanges(false)}
                    >
                      Cancelar
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )}
          <Button variant="outline" onPress={print}>
            Imprimir o guardar PDF
          </Button>
        </CardContent>
      </Card>
      {estimate.status === 'accepted' && tenant.iban ? (
        <PendingPaymentsCard
          iban={tenant.iban}
          estimateNumber={estimate.number}
          invoices={state.data.pendingInvoices}
        />
      ) : null}
    </main>
  )
}

/** Transfer instructions only for invoices that exist and still have a balance. */
function PendingPaymentsCard({
  iban,
  estimateNumber,
  invoices,
}: {
  iban: string
  estimateNumber: string
  invoices: PublicPendingInvoice[] | undefined
}) {
  const owed = invoices ?? []
  const reference = owed.length === 1 && owed[0] ? `Factura ${owed[0].number}` : null
  return (
    <Card className="mx-auto max-w-3xl print:hidden">
      <CardContent className="space-y-3 pt-6">
        <h2 className="font-semibold">Pagar por transferencia bancaria</h2>
        {invoices === undefined ? (
          <p className="text-muted-foreground text-sm">
            Consulta con la empresa el importe y el vencimiento de tu factura antes de pagar.
          </p>
        ) : owed.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            Ahora mismo no tienes ninguna factura pendiente de pago de este presupuesto. Cuando la
            empresa emita la siguiente, te enviará la factura con el importe y el vencimiento.
          </p>
        ) : (
          <>
            <ul className="divide-border divide-y text-sm">
              {owed.map((invoice) => (
                <li
                  key={invoice.number}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 py-2"
                >
                  <span className="font-medium">Factura {invoice.number}</span>
                  <span className="tabular-nums">
                    Quedan {formatEuros(invoice.outstandingCents)}
                    {invoice.dueDate ? ` · vence el ${invoice.dueDate}` : ''}
                  </span>
                </li>
              ))}
            </ul>
            <div className="bg-muted/60 space-y-1 rounded-lg p-3 text-sm">
              <p className="text-muted-foreground text-xs">IBAN</p>
              <p className="font-mono font-medium break-all">{iban}</p>
              <p className="text-muted-foreground pt-2 text-xs">Concepto de la transferencia</p>
              <p className="font-medium">{reference ?? 'El número de la factura que pagas'}</p>
            </div>
            <TransferCopyButtons
              iban={iban}
              reference={reference ?? `Presupuesto ${estimateNumber}`}
            />
            <p className="text-muted-foreground text-xs">
              La transferencia se realiza desde tu banco. Este enlace no confirma automáticamente el
              pago; la empresa lo registrará cuando lo reciba.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  )
}

function TransferCopyButtons({ iban, reference }: { iban: string; reference: string }) {
  const [copied, setCopied] = useState<string>()
  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(`${label} copiado.`)
    } catch {
      setCopied('No se pudo copiar. Selecciona el texto y cópialo manualmente.')
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" onPress={() => void copy(iban, 'IBAN')}>
        Copiar IBAN
      </Button>
      <Button variant="outline" onPress={() => void copy(reference, 'Concepto')}>
        Copiar concepto
      </Button>
      <output className="text-muted-foreground text-xs">{copied}</output>
    </div>
  )
}
