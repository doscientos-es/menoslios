import { Button } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'

import { FormError, useCompanyActions, useSession, useSignOut } from '@/features/auth'
import {
  billingCatalogQuery,
  billingPreviewQuery,
  billingProfileQuery,
  planLabel,
  formatEuros,
  MAX_BILLING_SEATS,
  startOnboardingCheckout,
  submitToRedsys,
  SubscriptionBillingProfileForm,
  subscriptionTaxQuery,
  subscriptionTerritories,
  tenantAccessQuery,
  type Interval,
} from '@/features/billing'
import { moduleCatalogQuery, modules } from '@/features/product-modules'
import { FlowBrand, FlowIllustration, FlowProgress } from '@/shared/ui/public-flow'

import { companyOnboardingQuery, onboardingSandboxQuery } from '../application/company-onboarding'
import {
  clearConfirmedOnboardingDraft,
  onboardingDraftKey,
} from '../application/onboarding-draft-storage'
import { loadOnboardingDraft, saveOnboardingDraft } from '../application/onboarding-selection-draft'
import { offerModules, onboardingOffer, publicBookingUrl, type OfferModule } from '../domain/offer'
import { ModuleCards } from './module-cards'

const steps = ['Módulos', 'Licencias', 'Suscripción', 'Puesta en marcha']
const bookingUrl = publicBookingUrl(
  import.meta.env.VITE_MENOSLIOS_ONBOARDING_BOOKING_URL,
  import.meta.env.VITE_ABACO_ONBOARDING_BOOKING_URL,
)

export function WelcomePage() {
  const session = useSession()
  if (!session?.tenantId) return null
  const draftKey = onboardingDraftKey(session.tenantId, session.userId)
  return (
    <CompanyWelcome
      key={draftKey}
      draftKey={draftKey}
      tenantId={session.tenantId}
      email={session.email}
    />
  )
}

function CompanyWelcome({
  tenantId,
  email,
  draftKey,
}: {
  tenantId: string
  email: string
  draftKey: string
}) {
  const session = useSession()
  const companyActions = useCompanyActions()
  const signOut = useSignOut()
  const otherCompanies = session?.companies?.filter((company) => company.id !== tenantId) ?? []
  const status = useQuery({
    ...companyOnboardingQuery(tenantId),
    refetchInterval: (query) =>
      ['booking', 'pending'].includes(query.state.data?.stage ?? '') ? 4000 : false,
  })
  const cache = useQueryClient()
  const router = useRouter()
  const navigate = useNavigate()
  const [returnedFromTest, setReturnedFromTest] = useState(
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('pago') === 'prueba',
  )
  const [step, setStep] = useState(returnedFromTest ? 2 : 0)
  const stage = status.data?.stage
  const sandbox = useQuery({ ...onboardingSandboxQuery(tenantId), enabled: stage === 'selection' })
  const sandboxInProgress = stage === 'selection' && sandbox.data === 'pending'
  const sandboxComplete = stage === 'selection' && returnedFromTest && sandbox.data === 'succeeded'
  const sandboxWaiting =
    stage === 'selection' && (sandboxInProgress || (returnedFromTest && sandbox.isPending))
  const activeStep =
    stage === 'booking' || stage === 'complete' || sandboxComplete
      ? 3
      : stage === 'pending' || stage === 'billing_issue' || sandboxWaiting
        ? 2
        : step

  const previousStep = useRef(activeStep)
  const stepHeading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (previousStep.current === activeStep) return
    previousStep.current = activeStep
    window.scrollTo(0, 0)
    stepHeading.current?.focus({ preventScroll: true })
  }, [activeStep])

  useEffect(() => {
    clearConfirmedOnboardingDraft(draftKey, stage)
  }, [draftKey, stage])

  useEffect(() => {
    if (stage !== 'complete') return
    void (async () => {
      await cache.invalidateQueries({ queryKey: tenantAccessQuery(tenantId).queryKey })
      await router.invalidate()
      await navigate({ to: '/', replace: true })
    })()
  }, [cache, navigate, router, stage, tenantId])

  return (
    <main className="public-flow">
      <div className="flow-wrap space-y-4 pb-6 [--flow-width:54rem]">
        <header className="space-y-3 pb-2">
          <div className="flow-top">
            <FlowBrand />
            <div className="flex flex-wrap items-center gap-2">
              {otherCompanies.length ? (
                <label className="text-sm">
                  Cambiar de empresa
                  <select
                    className="border-input bg-card ml-2 rounded-lg border px-2 py-1"
                    value=""
                    onChange={(event) => {
                      const id = event.target.value
                      if (id) void companyActions.switchTo(id)
                    }}
                  >
                    <option value="">Seleccionar…</option>
                    {otherCompanies.map((company) => (
                      <option key={company.id} value={company.id}>
                        {company.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <Button variant="outline" size="sm" onPress={() => void signOut()}>
                Cerrar sesión
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1
              ref={stepHeading}
              tabIndex={-1}
              className="text-xl font-extrabold tracking-tight sm:text-2xl"
            >
              Configura Menos Líos
            </h1>
            <span className="flow-kicker">Puesta en marcha</span>
          </div>
          <FlowProgress labels={steps} step={activeStep} name="Pasos del alta" />
        </header>
        {status.isError ? (
          <div className="bg-card border-border space-y-3 rounded-xl border p-5">
            <p role="alert">No se pudo comprobar el estado del alta.</p>
            <Button variant="outline" onPress={() => void status.refetch()}>
              Reintentar
            </Button>
          </div>
        ) : null}
        {status.isPending || stage === 'complete' ? <output>Comprobando tu acceso…</output> : null}
        {stage === 'selection' && !sandboxComplete && !sandboxWaiting ? (
          <PlanSelection
            draftKey={draftKey}
            tenantId={tenantId}
            onStep={setStep}
            step={step}
            failed={status.data?.failed === true || sandbox.data === 'failed'}
            sandbox={sandbox.data != null}
            checkingSandbox={sandbox.isPending}
            sandboxProblem={sandbox.data === 'unavailable' || (returnedFromTest && sandbox.isError)}
            refresh={() => void Promise.all([status.refetch(), sandbox.refetch()])}
          />
        ) : null}
        {sandboxWaiting ? (
          <section className="flow-panel flow-enter space-y-3 p-5 sm:p-6">
            <h2 className="text-xl font-semibold">Comprobando el pago de prueba</h2>
            <p>Esperamos la confirmación de Redsys. No se te cobrará nada.</p>
            <Button variant="outline" onPress={() => void sandbox.refetch()}>
              Comprobar estado
            </Button>
          </section>
        ) : null}
        {sandboxComplete ? (
          <section className="flow-panel flow-enter space-y-3 p-5 sm:p-6">
            <h2 className="text-xl font-semibold">Pago de prueba confirmado</h2>
            <p>
              Redsys ha confirmado la operación. No se ha cobrado nada ni se ha activado una
              suscripción.
            </p>
            <p>
              En un alta real, aquí podrías reservar la puesta en marcha. Esta prueba no reserva una
              cita.
            </p>
            <Button
              variant="outline"
              onPress={() => {
                setReturnedFromTest(false)
                void navigate({ to: '/bienvenida', search: {}, replace: true })
              }}
            >
              Volver al resumen
            </Button>
          </section>
        ) : null}
        {stage === 'pending' ? (
          <section className="flow-panel flow-enter space-y-3 p-5 sm:p-6">
            <h2 className="text-xl font-semibold">Estamos comprobando el pago</h2>
            <p>
              Esperamos la confirmación de Redsys. No vuelvas a pagar ni cierres otra operación.
              Puedes volver más tarde desde tu cuenta.
            </p>
            <Button variant="outline" onPress={() => void status.refetch()}>
              Comprobar estado
            </Button>
          </section>
        ) : null}
        {stage === 'billing_issue' ? (
          <section className="flow-panel flow-enter space-y-3 p-5 sm:p-6">
            <h2 className="text-xl font-semibold">Necesitamos revisar tu suscripción</h2>
            <p>
              Contacta con Menos Líos para recuperar tu alta. No repitas el pago mientras se revisa.
            </p>
            <Button variant="outline" onPress={() => void status.refetch()}>
              Comprobar estado
            </Button>
          </section>
        ) : null}
        {stage === 'booking' ? (
          <BookingStep
            reference={status.data?.booking_reference ?? null}
            email={email}
            refresh={() => void status.refetch()}
          />
        ) : null}
      </div>
    </main>
  )
}

function BookingStep({
  reference,
  email,
  refresh,
}: {
  reference: string | null
  email: string
  refresh: () => void
}) {
  const url = bookingUrl && reference ? new URL(bookingUrl) : null
  url?.searchParams.set('abaco_reference', reference ?? '')
  return (
    <section className="flow-panel flow-enter space-y-4 p-5 sm:p-6">
      <p className="flow-kicker">Suscripción confirmada</p>
      <h2 className="text-xl font-semibold">Reserva tu sesión de puesta en marcha</h2>
      <p>Elige una hora. Configuraremos tus módulos y te ayudaremos a importar tus Excel.</p>
      {url ? (
        <>
          <p className="text-muted-foreground text-sm">
            Reserva con <strong>{email}</strong>. Si Cal.com no rellena la referencia de Menos Líos,
            copia este código:
          </p>
          <code className="bg-muted block w-fit rounded px-2 py-1 text-xs break-all sm:text-sm">
            {reference}
          </code>
          <div className="flex flex-wrap gap-3">
            <a
              href={url.href}
              target="_blank"
              rel="noopener noreferrer"
              className="flow-link flow-link--primary"
            >
              Ver horas disponibles ↗
            </a>
            <Button variant="outline" onPress={refresh}>
              Comprobar mi reserva
            </Button>
          </div>
        </>
      ) : (
        <p role="alert">
          No se puede abrir la agenda con esta cuenta. Contacta con Menos Líos para completar la
          reserva sin volver a pagar.
        </p>
      )}
      <p className="text-muted-foreground text-sm">
        En cuanto se confirme la cita, tendrás acceso. No hace falta esperar a la reunión.
      </p>
    </section>
  )
}

function PlanSelection({
  draftKey,
  tenantId,
  step,
  onStep,
  failed,
  sandbox,
  checkingSandbox,
  sandboxProblem,
  refresh,
}: {
  draftKey: string
  tenantId: string
  step: number
  onStep: (step: number) => void
  failed: boolean
  sandbox: boolean
  checkingSandbox: boolean
  sandboxProblem: boolean
  refresh: () => void
}) {
  const rates = useQuery(billingCatalogQuery)
  const moduleRates = useQuery(moduleCatalogQuery)
  const agreement = useQuery(billingPreviewQuery(tenantId))
  const agreed = agreement.data?.next_managed ? (agreement.data.next ?? undefined) : undefined
  const profile = useQuery({ ...billingProfileQuery(tenantId), enabled: step === 2 && !sandbox })
  const fiscal = useQuery({
    ...subscriptionTaxQuery(tenantId),
    enabled: step === 2 && !sandbox && Boolean(profile.data),
  })
  const [fiscalDraft, setFiscalDraft] = useState(false)
  const taxReady =
    !fiscalDraft && !fiscal.isError && !fiscal.isFetching && fiscal.data?.status === 'ready'
  const canPay =
    !checkingSandbox &&
    !sandboxProblem &&
    (sandbox || Boolean(bookingUrl && profile.data && taxReady))
  const [restored] = useState(() => loadOnboardingDraft(draftKey))
  const [selected, setSelected] = useState<OfferModule[]>(restored?.modules ?? [])
  const [seats, setSeats] = useState(String(restored?.seats ?? 1))
  const [selectedPeriod, setPeriod] = useState<Interval>(restored?.period ?? 'month')
  useEffect(() => {
    saveOnboardingDraft(draftKey, selected, seats, selectedPeriod)
  }, [draftKey, selected, seats, selectedPeriod])
  const period = agreed?.period ?? selectedPeriod
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const offers = offerModules.flatMap((code) => {
    const rate = moduleRates.data?.find((item) => item.code === code)
    return rate ? [{ ...rate, code }] : []
  })
  const quote = onboardingOffer(
    rates.data ?? [],
    offers,
    selected,
    Number(seats),
    period,
    agreed,
    agreement.data?.vat_percent,
  )
  const periodLabel = period === 'year' ? 'año' : 'mes'

  async function pay() {
    if (busy || !quote || !consent || !canPay) return
    setBusy(true)
    setError(null)
    try {
      const result = await startOnboardingCheckout(
        tenantId,
        quote.terms,
        selected,
        bookingUrl,
        sandbox,
      )
      if (!result.ok) {
        setError(result.message)
        setConsent(false)
        await Promise.all([rates.refetch(), moduleRates.refetch(), agreement.refetch()])
      } else if (result.form) submitToRedsys(result.form)
      else if (!result.paidByBalance)
        setError('No se recibió el acceso al pago. Comprueba el estado antes de reintentar.')
      refresh()
    } catch {
      setError('No se pudo abrir el pago. Comprueba el estado antes de reintentar.')
      refresh()
    } finally {
      setBusy(false)
    }
  }

  if (rates.isPending || moduleRates.isPending || agreement.isPending)
    return <output>Cargando el catálogo…</output>
  if (
    rates.isError ||
    moduleRates.isError ||
    agreement.isError ||
    offers.length !== offerModules.length
  )
    return (
      <div className="bg-card border-border space-y-3 rounded-xl border p-5">
        <p role="alert">No se pudo cargar la oferta completa. No se ha iniciado ningún cobro.</p>
        <Button
          variant="outline"
          onPress={() =>
            void Promise.all([rates.refetch(), moduleRates.refetch(), agreement.refetch()])
          }
        >
          Reintentar
        </Button>
      </div>
    )

  return (
    <div className="space-y-4">
      {restored && step === 0 ? (
        <p className="text-muted-foreground text-sm">
          Recuperamos tu selección de este navegador. Revisa los precios actuales antes de
          confirmar.
        </p>
      ) : null}
      {failed ? (
        <output className="bg-card border-border block rounded-xl border p-4">
          El último pago no se completó. Puedes volver a elegir y reintentarlo.
        </output>
      ) : null}
      <div key={step} className="flow-enter space-y-4">
        {step === 0 ? (
          <>
            <section className="flow-panel grid items-center gap-3 p-4 min-[400px]:grid-cols-[1fr_7.5rem] sm:grid-cols-[1fr_12rem] sm:p-6">
              <div>
                <h2 className="text-xl font-bold">Añade lo que te ayude</h2>
                <p className="flow-muted mt-1 text-sm">
                  Clientes, presupuestos, trabajos y facturación ya van incluidos. Estos módulos son
                  opcionales.
                </p>
              </div>
              <div className="flow-hero-art hidden min-[400px]:block">
                <FlowIllustration variant="start" />
              </div>
            </section>
            <ModuleCards
              offers={offers}
              selected={selected}
              toggle={(code) => {
                setConsent(false)
                setSelected((current) =>
                  current.includes(code) ? current.filter((c) => c !== code) : [...current, code],
                )
              }}
            />
          </>
        ) : null}
        {step === 1 ? (
          <section className="flow-panel flow-enter space-y-4 p-5 sm:p-6">
            <h2 className="text-xl font-semibold">¿Cuántas personas necesitan entrar?</h2>
            <p className="text-muted-foreground">
              Tu plaza está incluida. Añade una por cada persona que vaya a entrar.
            </p>
            {agreed ? (
              <div className="bg-muted rounded-lg px-3 py-2 text-sm">
                <p className="font-semibold">Condiciones pactadas para tu empresa</p>
                <p>
                  {planLabel(agreed.plan, rates.data)} · {agreed.seats}{' '}
                  {agreed.seats === 1 ? 'licencia' : 'licencias'} ·{' '}
                  {period === 'year' ? 'Pago anual' : 'Pago mensual'}
                </p>
              </div>
            ) : (
              <>
                <label className="grid w-fit gap-2 font-medium">
                  Licencias, incluyéndote
                  <input
                    className="border-input bg-background w-32 rounded-lg border px-3 py-2"
                    type="number"
                    min={1}
                    max={MAX_BILLING_SEATS}
                    step={1}
                    value={seats}
                    onChange={(event) => {
                      setSeats(event.target.value)
                      setConsent(false)
                    }}
                  />
                </label>
                {quote ? (
                  <p className="text-sm">
                    Plazas adicionales: {formatEuros(quote.seatsCents / 100)}/{periodLabel}, sin
                    IVA.
                  </p>
                ) : (
                  <p className="text-muted-foreground text-sm">
                    Introduce entre 1 y {MAX_BILLING_SEATS} licencias.
                  </p>
                )}
                <fieldset className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <legend className="mb-2 font-medium">Periodicidad de pago</legend>
                  {(['month', 'year'] as const).map((value) => (
                    <label
                      key={value}
                      className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-[#dae5d3] p-3 font-semibold has-checked:border-[#547751] has-checked:bg-[#edf5e5]"
                    >
                      <input
                        type="radio"
                        className="accent-primary"
                        name="period"
                        value={value}
                        checked={period === value}
                        onChange={() => {
                          setPeriod(value)
                          setConsent(false)
                        }}
                      />
                      {value === 'month' ? 'Mensual' : 'Anual, en un solo cobro'}
                    </label>
                  ))}
                </fieldset>
              </>
            )}
          </section>
        ) : null}
        {step === 2 && quote ? (
          <section className="flow-panel space-y-4 p-4 sm:p-6">
            <h2 className="text-xl font-semibold">Revisa y activa tu suscripción</h2>
            <dl className="grid grid-cols-[1fr_auto] gap-2 rounded-xl bg-[#edf5e5] p-3 text-sm">
              <dt>
                {agreed
                  ? `${planLabel(agreed.plan, rates.data)} · ${agreed.seats} licencias pactadas`
                  : 'Plan base · 1 licencia'}
              </dt>
              <dd>{formatEuros(quote.baseCents / 100)}</dd>
              {!agreed && quote.terms.seats > 1 ? (
                <>
                  <dt>{quote.terms.seats - 1} licencias adicionales</dt>
                  <dd>{formatEuros(quote.seatsCents / 100)}</dd>
                </>
              ) : null}
              {quote.extras.map((item) =>
                item ? (
                  <div key={item.code} className="contents">
                    <dt>{modules[item.code].name}</dt>
                    <dd>
                      {formatEuros(
                        (period === 'year' ? item.yearly_cents : item.monthly_cents) / 100,
                      )}
                    </dd>
                  </div>
                ) : null,
              )}
              {sandbox || taxReady ? (
                <>
                  <dt>IVA ({quote.terms.vat_percent} %)</dt>
                  <dd>{formatEuros((quote.terms.amount_cents - quote.terms.net_cents) / 100)}</dd>
                  <dt className="border-border border-t pt-2 font-semibold">
                    {sandbox ? 'Total de prueba' : 'Total a pagar ahora'}
                  </dt>
                  <dd className="border-border border-t pt-2 font-semibold">
                    {formatEuros(quote.terms.amount_cents / 100)} / {periodLabel}
                  </dd>
                </>
              ) : null}
            </dl>
            {sandbox ? (
              <p className="text-muted-foreground text-sm">
                Entorno de prueba. Usa una{' '}
                <a
                  className="font-medium underline"
                  href="https://pagosonline.redsys.es/desarrolladores-inicio/integrate-con-nosotros/tarjetas-y-entornos-de-prueba/"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  tarjeta de prueba de Redsys
                </a>
                . No habrá cobros, facturas ni renovaciones.
              </p>
            ) : (
              <>
                <p className="text-muted-foreground text-sm">
                  Renovación automática cada {periodLabel}. Puedes desactivarla desde tu plan.
                  Después, reserva tu puesta en marcha.
                </p>
                <SubscriptionBillingProfileForm
                  tenantId={tenantId}
                  onChange={() => {
                    setFiscalDraft(true)
                    setConsent(false)
                  }}
                  onSaved={() => setFiscalDraft(false)}
                />
                <div
                  className="border-border space-y-1 rounded-lg border p-3 text-sm"
                  aria-live="polite"
                >
                  {!profile.data || fiscalDraft ? (
                    <p>Guarda los datos fiscales para calcular el total.</p>
                  ) : fiscal.isError ? (
                    <>
                      <p>No se pudo comprobar el territorio fiscal.</p>
                      <Button variant="outline" onPress={() => void fiscal.refetch()}>
                        Reintentar
                      </Button>
                    </>
                  ) : fiscal.isFetching || !fiscal.data ? (
                    <p>Comprobando territorio fiscal…</p>
                  ) : (
                    <>
                      <p>
                        Territorio de facturación:{' '}
                        <strong>{subscriptionTerritories[fiscal.data.territory]}</strong>
                      </p>
                      {fiscal.data.status === 'outside_iva' ? (
                        <p>
                          Fuera del territorio de aplicación del IVA. Revisaremos el impuesto
                          aplicable antes de cobrar. Contacta con Menos Líos para continuar.
                        </p>
                      ) : fiscal.data.status === 'review' &&
                        fiscal.data.declared &&
                        fiscal.data.declared !== fiscal.data.detected ? (
                        <p>
                          Has elegido{' '}
                          <strong>{subscriptionTerritories[fiscal.data.declared]}</strong>, pero tu
                          código postal indica{' '}
                          <strong>{subscriptionTerritories[fiscal.data.detected]}</strong>. Corrige
                          los datos fiscales o contacta con Menos Líos. No se iniciará ningún cobro
                          hasta resolverlo.
                        </p>
                      ) : fiscal.data.status === 'review' ? (
                        <p>
                          Revisa el código postal o contacta con Menos Líos. No se iniciará ningún
                          cobro hasta resolverlo.
                        </p>
                      ) : null}
                    </>
                  )}
                </div>
              </>
            )}
            <label className="flex items-start gap-2 text-sm">
              <input
                className="accent-primary mt-0.5 size-4"
                type="checkbox"
                checked={consent && canPay}
                disabled={!canPay || busy}
                onChange={(event) => setConsent(event.target.checked)}
              />
              {sandbox
                ? 'Confirmo la selección y quiero probar el pago.'
                : 'Confirmo las licencias, los módulos y el pago recurrente mostrado.'}
            </label>
            {!sandbox && !bookingUrl ? (
              <p role="alert">
                La agenda de puesta en marcha no está configurada. Todavía no se puede pagar.
              </p>
            ) : null}
            {sandboxProblem ? (
              <p role="alert">
                No se pudo comprobar el pago de prueba. Vuelve a comprobar el estado antes de
                reintentar.
              </p>
            ) : null}
            {sandboxProblem ? (
              <Button variant="outline" onPress={refresh}>
                Comprobar estado
              </Button>
            ) : null}
            <FormError message={error} />
          </section>
        ) : null}
      </div>
      <div className="flow-sticky flex flex-wrap items-center justify-between gap-2">
        {step > 0 ? (
          <Button
            variant="outline"
            className="min-h-12"
            isDisabled={busy}
            onPress={() => onStep(step - 1)}
          >
            Atrás
          </Button>
        ) : (
          <p className="flow-muted text-xs sm:text-sm">
            {selected.length} {selected.length === 1 ? 'módulo añadido' : 'módulos añadidos'}
          </p>
        )}
        {step < 2 ? (
          <Button
            className="min-h-12"
            isDisabled={step === 1 && !quote}
            onPress={() => onStep(step + 1)}
          >
            {step === 0 ? 'Elegir licencias' : 'Revisar suscripción'}
          </Button>
        ) : quote ? (
          <Button
            className="min-h-12"
            isDisabled={busy || !consent || !canPay}
            onPress={() => void pay()}
          >
            {busy ? 'Abriendo Redsys…' : sandbox ? 'Pagar en Redsys de prueba' : 'Pagar con Redsys'}
          </Button>
        ) : null}
      </div>
    </div>
  )
}
