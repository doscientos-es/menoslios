import { ArrowRight, Check, Minus, Plus } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'

import { coreFeatures, moduleCatalogQuery, modules } from '@/features/product-modules'
import { FlowBrand, FlowIllustration } from '@/shared/ui/public-flow'

import { billingCatalogQuery } from '../application/billing-actions'
import { catalogQuote, formatEuros, MAX_BILLING_SEATS, type Interval } from '../domain/plans'
import {
  offerModuleCents,
  standardOffer,
  standardOfferModules,
  type OfferModule,
} from '../domain/standard-offer'
import { CustomPlanCard } from './custom-plan-card'

function PricingLine({ label, cents }: { label: string; cents: number }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt>{label}</dt>
      <dd className="shrink-0 tabular-nums">{formatEuros(cents / 100)}</dd>
    </div>
  )
}

function PricingAction({ viewer }: { viewer: 'guest' | 'admin' | 'worker' }) {
  const icon = <ArrowRight size={17} aria-hidden="true" />
  if (viewer === 'guest')
    return (
      <Link to="/registro" className="flow-link flow-link--primary w-full">
        Crear mi cuenta {icon}
      </Link>
    )
  if (viewer === 'admin')
    return (
      <Link to="/ajustes" search={{ tab: 'plan' }} className="flow-link flow-link--primary w-full">
        Plan y facturación {icon}
      </Link>
    )
  return (
    <Link to="/" className="flow-link flow-link--primary w-full">
      Volver a Menos Líos {icon}
    </Link>
  )
}

export function PublicPricing({ viewer }: { viewer: 'guest' | 'admin' | 'worker' }) {
  const rates = useQuery({ ...billingCatalogQuery, refetchOnMount: 'always' })
  const addons = useQuery({ ...moduleCatalogQuery, refetchOnMount: 'always' })
  const [period, setPeriod] = useState<Interval>('year')
  const [seatsText, setSeats] = useState('1')
  const [selected, setSelected] = useState<OfferModule[]>([])
  const seats = Number(seatsText)
  const valid = Number.isInteger(seats) && seats >= 1
  const catalog = rates.data ?? []
  const base = catalog.find((rate) => rate.plan === 'standard')
  const availableAddons = standardOfferModules.flatMap((code) => {
    const rate = addons.data?.find((item) => item.code === code)
    return rate ? [{ ...rate, code }] : []
  })
  const quote =
    !addons.isError || selected.length === 0
      ? standardOffer(catalog, availableAddons, selected, seats, period)
      : null
  const extraSeatCents = base
    ? catalogQuote({ ...base, seats: 2 }, period).net_cents -
      catalogQuote({ ...base, seats: 1 }, period).net_cents
    : null
  const saving = base ? base.monthly_cents * 12 - base.yearly_cents : 0
  const hasTwoMonths = Boolean(base && base.monthly_cents > 0 && saving === base.monthly_cents * 2)
  const moduleName = (code: OfferModule) => (code === 'ai' ? 'Lía' : modules[code].name)
  const unit = period === 'year' ? 'año' : 'mes'
  const adjustSeats = (by: number) =>
    setSeats(String(Math.max(1, Math.min(MAX_BILLING_SEATS, (valid ? seats : 1) + by))))

  return (
    <main className="public-flow">
      <div className="flow-wrap">
        <header className="flow-top">
          <FlowBrand />
          {viewer === 'guest' ? (
            <Link to="/entrar" className="flow-link">
              Ya tengo cuenta
            </Link>
          ) : (
            <Link to="/" className="flow-link">
              Volver a la app
            </Link>
          )}
        </header>
        <div className="grid items-start gap-5 pt-2 pb-7 lg:grid-cols-[1fr_0.91fr] lg:gap-8 lg:pt-7 lg:pb-12">
          <section className="flow-enter space-y-3 lg:space-y-5">
            <p className="flow-kicker">Planes y precios</p>
            <h1 className="max-w-[13ch] text-[clamp(2rem,6.5vw,4.25rem)] leading-[1.04] font-extrabold tracking-[-0.055em]">
              Tu trabajo, en un solo sitio.
            </h1>
            <p className="flow-muted max-w-[43ch] text-sm leading-relaxed sm:text-base">
              Presupuesta, organiza los trabajos y factura. Empieza con una persona y añade lo que
              necesites.
            </p>
            <div className="flow-hero-art hidden max-w-lg lg:block">
              <FlowIllustration />
            </div>
          </section>
          <section
            className="flow-panel flow-enter relative min-w-0 space-y-4 p-4 sm:p-6"
            aria-labelledby="price-heading"
          >
            <div>
              <h2 id="price-heading" className="text-xl font-semibold sm:text-2xl">
                Configura tu plan
              </h2>
            </div>
            <fieldset className="grid grid-cols-2 gap-2">
              <legend className="mb-2 text-sm font-bold">Periodicidad del pago</legend>
              {(['month', 'year'] as const).map((value) => (
                <label
                  key={value}
                  className="flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border border-[#dae5d3] bg-white px-3 py-2 text-sm font-bold has-checked:border-[#547751] has-checked:bg-[#edf5e5]"
                >
                  <input
                    name="pricing-period"
                    type="radio"
                    value={value}
                    checked={period === value}
                    onChange={() => setPeriod(value)}
                    className="size-4 shrink-0 accent-[#2a4928]"
                  />
                  {value === 'month' ? 'Mensual' : 'Anual'}
                </label>
              ))}
            </fieldset>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label htmlFor="pricing-seats" className="text-sm font-bold">
                Personas con acceso
              </label>
              <div className="flex items-center gap-1 rounded-xl border border-[#dae5d3] p-1">
                <button
                  type="button"
                  aria-label="Quitar una plaza"
                  disabled={!valid || seats <= 1}
                  onClick={() => adjustSeats(-1)}
                  className="grid size-11 place-items-center rounded-lg bg-[#edf5e5] disabled:opacity-40"
                >
                  <Minus size={16} />
                </button>
                <input
                  id="pricing-seats"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MAX_BILLING_SEATS}
                  step={1}
                  value={seatsText}
                  onChange={(event) => setSeats(event.currentTarget.value)}
                  className="w-14 [appearance:textfield] rounded-md py-2 text-center text-sm font-bold [&::-webkit-inner-spin-button]:appearance-none"
                />
                <button
                  type="button"
                  aria-label="Añadir una plaza"
                  disabled={valid && seats >= MAX_BILLING_SEATS}
                  onClick={() => adjustSeats(1)}
                  className="grid size-11 place-items-center rounded-lg bg-[#edf5e5] disabled:opacity-40"
                >
                  <Plus size={16} />
                </button>
              </div>
            </div>
            {rates.isPending ? (
              <output className="flow-muted text-sm">Cargando precios…</output>
            ) : null}
            {rates.isError ? (
              <div role="alert" className="space-y-2">
                <p>No se pudieron cargar los precios.</p>
                <button className="flow-link" type="button" onClick={() => void rates.refetch()}>
                  Reintentar precios
                </button>
              </div>
            ) : null}
            {rates.isSuccess && valid && seats > MAX_BILLING_SEATS ? <CustomPlanCard /> : null}
            {rates.isSuccess && !base ? (
              <p role="alert" className="flow-muted text-sm">
                La tarifa por persona no está disponible ahora.
              </p>
            ) : null}
            {!valid ? (
              <output className="flow-muted block text-sm">Indica al menos una persona.</output>
            ) : null}
            {extraSeatCents !== null && !rates.isError ? (
              <p className="flow-muted -mt-2 text-sm">
                1 plaza incluida. Cada plaza extra: {formatEuros(extraSeatCents / 100)} / {unit},
                sin IVA.
              </p>
            ) : null}
            {addons.isPending ? (
              <output className="flow-muted text-sm">Cargando módulos…</output>
            ) : null}
            {addons.isError ? (
              <div role="alert" className="space-y-2 text-sm">
                <p>No se pudieron cargar los módulos.</p>
                <button type="button" className="flow-link" onClick={() => void addons.refetch()}>
                  Reintentar módulos
                </button>
              </div>
            ) : null}
            {addons.isSuccess && availableAddons.length > 0 ? (
              <fieldset className="min-w-0">
                <legend className="mb-2 text-sm font-bold">Módulos opcionales</legend>
                <div className="divide-y divide-[#dae5d3] border-y border-[#dae5d3]">
                  {availableAddons.map((addon) => (
                    <label
                      key={addon.code}
                      className="flex min-h-14 cursor-pointer flex-wrap items-center justify-between gap-x-3 gap-y-1 px-2 py-2 hover:bg-[#f4f7ef] has-checked:bg-[#edf5e5]"
                    >
                      <span className="flex min-w-0 flex-1 items-start gap-2">
                        <input
                          type="checkbox"
                          checked={selected.includes(addon.code)}
                          onChange={(event) => {
                            const checked = event.currentTarget.checked
                            setSelected((previous) =>
                              checked
                                ? [...previous, addon.code]
                                : previous.filter((code) => code !== addon.code),
                            )
                          }}
                          className="mt-0.5 size-4 shrink-0 accent-[#2a4928]"
                        />
                        <span className="text-sm font-semibold">
                          {moduleName(addon.code)}
                          <span className="flow-muted block text-xs font-normal">
                            {addon.code === 'ai'
                              ? '1 licencia de Lía para una persona administradora. Incluye la conexión con ChatGPT.'
                              : 'Por empresa'}
                          </span>
                        </span>
                      </span>
                      <span className="shrink-0 text-sm font-medium tabular-nums">
                        {formatEuros(offerModuleCents(addon, period) / 100)} / {unit}
                        <span className="sr-only"> sin IVA</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}
            {quote && !rates.isError ? (
              <div
                className="rounded-xl bg-[#edf5e5] px-4 py-3"
                aria-live="polite"
                aria-atomic="true"
              >
                <h3 className="text-sm font-semibold">Desglose del precio</h3>
                <dl className="mt-2 space-y-1.5 text-sm">
                  <PricingLine label="Plan base · 1 plaza" cents={quote.baseCents} />
                  {seats > 1 ? (
                    <PricingLine
                      label={seats === 2 ? '1 plaza adicional' : `${seats - 1} plazas adicionales`}
                      cents={quote.seatsCents}
                    />
                  ) : null}
                  {quote.extras.map((addon) =>
                    addon ? (
                      <PricingLine
                        key={addon.code}
                        label={addon.code === 'ai' ? 'Lía · 1 licencia' : modules[addon.code].name}
                        cents={offerModuleCents(addon, period)}
                      />
                    ) : null,
                  )}
                </dl>
                <p className="mt-3 flex flex-wrap items-baseline justify-between gap-1 border-t border-[#dae5d3] pt-3">
                  <span className="text-sm font-semibold">Total estimado</span>
                  <span className="flex flex-wrap items-baseline gap-x-1.5">
                    <strong className="text-2xl font-semibold tracking-tight tabular-nums">
                      {formatEuros(quote.terms.net_cents / 100)}
                    </strong>
                    <span className="flow-muted text-sm">/ {unit} · sin IVA</span>
                  </span>
                </p>
                <p className="flow-muted mt-2 text-sm leading-relaxed">
                  {period === 'year'
                    ? `Se cobran ${formatEuros(quote.terms.net_cents / 100)} sin IVA en un único pago al año.`
                    : 'Un pago al mes.'}
                </p>
                {period === 'year' && saving > 0 ? (
                  <p className="flow-muted mt-1 text-xs">
                    {hasTwoMonths
                      ? 'Dos meses de ahorro en la cuota base.'
                      : `Ahorras ${formatEuros(saving / 100)} al año en la cuota base.`}
                  </p>
                ) : null}
              </div>
            ) : null}
            <PricingAction viewer={viewer} />
            <p className="flow-muted text-center text-xs">
              Consulta el total con impuestos antes de confirmar.
            </p>
          </section>
        </div>
        <div className="flow-hero-art mb-6 lg:hidden">
          <FlowIllustration />
        </div>
        <section className="flow-panel mb-5 space-y-4 p-4 sm:p-6" aria-labelledby="base-features">
          <h2 id="base-features" className="text-lg font-bold">
            Lo esencial, ya incluido
          </h2>
          <ul className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {coreFeatures.map((feature) => (
              <li key={feature} className="flex items-start gap-2">
                <Check size={16} className="mt-0.5 shrink-0 text-[#467040]" aria-hidden="true" />
                {feature}
              </li>
            ))}
          </ul>
          <details className="border-t border-[#dae5d3] pt-3">
            <summary className="cursor-pointer text-sm font-bold">
              ¿Cuándo se renueva? ¿Y si quiero cancelar?
            </summary>
            <p className="flow-muted mt-2 max-w-prose text-sm">
              El plan se renueva al acabar cada periodo. Puedes desactivar la renovación y seguir
              usando el servicio hasta el final del periodo pagado.
            </p>
          </details>
        </section>
        <footer className="flow-muted pb-6 text-xs">Menos Líos · Un producto de Doscientos</footer>
      </div>
    </main>
  )
}
