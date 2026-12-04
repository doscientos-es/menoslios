import {
  Alert,
  AlertDescription,
  Button,
  FieldLegend,
  FieldSet,
  Input,
  PageHeader,
  PageHeaderDescription,
  PageHeaderHeading,
  PageHeaderTitle,
  PageStack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
} from '@doscientos/ui'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'

import { billingCatalogQuery, catalogQuote, type CatalogRate } from '@/features/billing'
import { centsToInput, formatEuros } from '@/shared/domain/money'

import { saveCatalogPlan } from '../application/platform-billing'
import {
  catalogFields,
  CatalogFieldError,
  catalogMonthlyCents,
  priceField,
  readCatalogUpdate,
  seatPriceField,
} from '../domain/catalog-update'
import { planSearch, type PlatformSearch } from '../domain/platform-navigation'
import { PlatformField } from './platform-form-field'
import { PlatformModuleCatalog } from './platform-module-catalog'
import {
  PlatformBackLink,
  PlatformEditLink,
  PlatformFeedback,
  PlatformLoading,
  PlatformMessage,
  platformPanelClass,
  PlatformRecordLink,
  platformActionClass,
} from './platform-ui'

export function PlatformCatalog({ search }: { search: PlatformSearch }) {
  const catalog = useQuery({ ...billingCatalogQuery, refetchOnWindowFocus: false })
  const plans = new Map<CatalogRate['plan'], CatalogRate[]>()
  for (const rate of catalog.data ?? []) {
    const group = plans.get(rate.plan)
    if (group) group.push(rate)
    else plans.set(rate.plan, [rate])
  }
  const plan = search.plan
  const selectedRates = plan ? plans.get(plan) : undefined
  const standardRate = plans.get('standard')?.[0]
  const legacyPlans = [...plans].filter(([id]) => id !== 'standard')
  const display = selectedRates?.[0]?.plan_info
  const editing = search.edicion === 'plan'

  return (
    <PageStack className="max-w-4xl">
      {plan ? (
        <PlatformBackLink search={editing ? planSearch(plan) : { vista: 'planes' }}>
          {editing ? 'Volver al plan' : 'Volver a planes y precios'}
        </PlatformBackLink>
      ) : null}
      <PageHeader>
        <PageHeaderHeading>
          <PageHeaderTitle>
            {editing && display ? `Editar ${display.name}` : (display?.name ?? 'Planes y precios')}
          </PageHeaderTitle>
          <PageHeaderDescription>
            {plan && !editing
              ? 'Información pública y tarifas por capacidad.'
              : 'El catálogo se publica en la página de precios. Los cambios no alteran las cuotas vigentes ni los precios pactados.'}
          </PageHeaderDescription>
        </PageHeaderHeading>
        {plan ? (
          display && !editing && !catalog.isError ? (
            <PlatformEditLink search={planSearch(plan, true)}>Editar plan</PlatformEditLink>
          ) : null
        ) : (
          <Link to="/precios" className={platformActionClass}>
            Ver precios públicos
          </Link>
        )}
      </PageHeader>
      {catalog.isPending ? <PlatformLoading>Cargando catálogo…</PlatformLoading> : null}
      {catalog.isError ? (
        <PlatformMessage
          title="No se pudo cargar el catálogo actualizado."
          onRetry={() => void catalog.refetch()}
        />
      ) : null}
      {editing && !catalog.isError ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-muted-foreground text-sm">
            Importes sin IVA. La cuota base anual equivale a 10 mensualidades. Las plazas
            adicionales de Menos Líos se cobran durante los 12 meses.
          </p>
          <Button
            variant="outline"
            size="sm"
            isDisabled={catalog.isFetching}
            onPress={() => void catalog.refetch()}
          >
            {catalog.isFetching ? 'Actualizando…' : 'Recargar catálogo'}
          </Button>
        </div>
      ) : null}
      {!catalog.isPending && !catalog.isError && plan && (!display || !selectedRates) ? (
        <PlatformMessage title="No se ha encontrado este plan en el catálogo." />
      ) : null}
      {plan && display && selectedRates ? (
        editing ? (
          <CatalogPlanForm
            key={plan}
            rates={selectedRates}
            display={display}
            unavailable={catalog.isError}
          />
        ) : (
          <CatalogPlanDetail rates={selectedRates} display={display} />
        )
      ) : null}
      {!plan && !catalog.isPending && !catalog.isError ? (
        <section aria-label="Catálogo de planes" className={platformPanelClass}>
          {standardRate ? (
            <div className="space-y-4 p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="font-semibold">Plan base de Menos Líos</h2>
                  <p className="text-muted-foreground text-sm">
                    Primera persona incluida. Importes sin IVA.
                  </p>
                </div>
                <PlatformEditLink search={planSearch('standard', true)}>
                  Editar cuota y asientos
                </PlatformEditLink>
              </div>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  ['Cuota mensual', standardRate.monthly_cents],
                  ['Cuota anual · 10 meses', standardRate.yearly_cents],
                  ['Asiento extra al mes', standardRate.seat_monthly_cents ?? 0],
                  ['Asiento extra al año', (standardRate.seat_monthly_cents ?? 0) * 12],
                ].map(([label, cents]) => (
                  <div key={label}>
                    <dt className="text-muted-foreground text-sm">{label}</dt>
                    <dd>
                      <span className="text-xl font-semibold tabular-nums">
                        {formatEuros(Number(cents))}
                      </span>
                      {label === 'Cuota anual · 10 meses' ? (
                        <span className="text-muted-foreground block text-xs">
                          Equivale a {formatEuros(Math.round(standardRate.yearly_cents / 12))}/mes
                        </span>
                      ) : null}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : (
            <PlatformMessage title="No está disponible la tarifa base de Menoslios." />
          )}
          {legacyPlans.length ? (
            <details className="border-border border-t">
              <summary className="focus-visible:outline-ring cursor-pointer px-4 py-3 text-sm font-semibold focus-visible:outline-2">
                Planes anteriores
              </summary>
              <Table aria-label="Tarifas de catálogo" density="compact">
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">Plan</TableHead>
                    <TableHead scope="col" className="text-right">
                      Mensual · sin IVA
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {legacyPlans.map(([id, planRates]) => {
                    const info = planRates[0]?.plan_info
                    const monthly = Math.min(
                      ...planRates.map((rate) => catalogQuote(rate, 'month').net_cents),
                    )
                    return (
                      <TableRow key={id}>
                        <TableCell className="whitespace-normal">
                          <PlatformRecordLink search={planSearch(id)}>
                            {info?.name ?? id}
                          </PlatformRecordLink>
                          <p className="text-muted-foreground text-xs">
                            {info?.audience ?? 'Sin datos comerciales'}
                          </p>
                          <p className="text-muted-foreground text-xs">
                            {planRates.length} {planRates.length === 1 ? 'tramo' : 'tramos'} de
                            capacidad
                          </p>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {planRates.length > 1 ? (
                            <span className="text-muted-foreground text-xs">Desde </span>
                          ) : null}
                          <span className="font-medium">{formatEuros(monthly)}</span>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </details>
          ) : null}
        </section>
      ) : null}
      {!plan ? (
        <section aria-labelledby="platform-module-catalog" className="space-y-3">
          <div>
            <h2 id="platform-module-catalog" className="text-lg font-semibold">
              Módulos y suplementos
            </h2>
            <p className="text-muted-foreground text-sm">
              Consulta el precio unitario y en qué planes se incluye cada módulo. Los cambios se
              aplican a nuevas activaciones.
            </p>
          </div>
          <PlatformModuleCatalog plans={plans} />
        </section>
      ) : null}
    </PageStack>
  )
}

function CatalogPlanDetail({
  rates,
  display,
}: {
  rates: CatalogRate[]
  display: NonNullable<CatalogRate['plan_info']>
}) {
  return (
    <section
      aria-label="Detalle del plan"
      className="border-border bg-card space-y-3 rounded-lg border p-3 sm:p-4"
    >
      <div className="space-y-1">
        <h2 className="text-sm font-semibold">Información pública</h2>
        <p className="text-muted-foreground text-sm">{display.audience}</p>
        <p className="text-sm">{display.benefit}</p>
      </div>
      <div className="border-border border-t pt-3">
        <h2 className="text-sm font-semibold">Tarifas sin IVA</h2>
        <dl className="divide-border divide-y">
          {rates.map((rate) => (
            <div
              key={rate.seats}
              className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm"
            >
              <dt className="font-medium">
                {rate.plan === 'scale'
                  ? `Desde ${rate.seats} personas`
                  : rate.seats === 1
                    ? '1 persona'
                    : `Hasta ${rate.seats} personas`}
              </dt>
              <dd className="flex flex-wrap gap-x-3 tabular-nums">
                <span>
                  {rate.plan === 'standard'
                    ? `${formatEuros(rate.monthly_cents)}/mes base + ${formatEuros(rate.seat_monthly_cents ?? 0)}/plaza adicional/mes`
                    : rate.plan === 'scale'
                      ? `${formatEuros(rate.monthly_cents)}/mes base + ${formatEuros(rate.seat_monthly_cents ?? 0)}/plaza/mes`
                      : `${formatEuros(rate.monthly_cents)}/mes`}
                </span>
                <span className="text-muted-foreground">
                  {rate.plan === 'standard'
                    ? `${formatEuros(rate.yearly_cents)} al año base + ${formatEuros((rate.seat_monthly_cents ?? 0) * 12)}/plaza adicional/año`
                    : rate.plan === 'scale'
                      ? `${formatEuros(rate.yearly_cents)} al año base + ${formatEuros((rate.seat_monthly_cents ?? 0) * 10)}/plaza/año`
                      : `${formatEuros(rate.yearly_cents)} al año`}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}

type CatalogDraft = { revision: number; values: Record<string, string> }

function CatalogPlanForm({
  rates,
  display,
  unavailable,
}: {
  rates: CatalogRate[]
  display: NonNullable<CatalogRate['plan_info']>
  unavailable: boolean
}) {
  const client = useQueryClient()
  const titleId = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const [validation, setValidation] = useState<Error | null>(null)
  const [draft, setDraft] = useState<CatalogDraft | null>(null)
  const savedValues: Record<string, string> = {
    name: display.name,
    audience: display.audience,
    benefit: display.benefit,
  }
  for (const rate of rates) savedValues[priceField(rate.seats)] = centsToInput(rate.monthly_cents)
  if (rates[0]?.plan === 'scale' || rates[0]?.plan === 'standard') {
    savedValues[seatPriceField] = centsToInput(rates[0].seat_monthly_cents ?? 0)
  }
  const values = draft?.values ?? savedValues
  const stale = draft !== null && draft.revision !== display.revision
  const fieldError = validation instanceof CatalogFieldError ? validation : null
  const mutation = useMutation({
    mutationFn: saveCatalogPlan,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: billingCatalogQuery.queryKey })
      setDraft(null)
    },
  })

  useEffect(() => {
    if (!fieldError) return
    const element = formRef.current?.elements.namedItem(fieldError.field)
    if (element instanceof HTMLElement) element.focus()
  }, [fieldError])

  function change(field: string, value: string) {
    if (fieldError?.field === field) setValidation(null)
    if (mutation.isSuccess) mutation.reset()
    const next = { ...values, [field]: value }
    setDraft(
      stale || Object.entries(savedValues).some(([name, saved]) => next[name] !== saved)
        ? { revision: draft?.revision ?? display.revision, values: next }
        : null,
    )
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft || stale || unavailable || mutation.isPending) return
    setValidation(null)
    mutation.reset()
    try {
      mutation.mutate(readCatalogUpdate(new FormData(event.currentTarget), rates))
    } catch (error) {
      setValidation(error instanceof Error ? error : new Error('Revisa los campos del plan.'))
    }
  }

  return (
    <form
      ref={formRef}
      aria-labelledby={titleId}
      noValidate
      onSubmit={submit}
      className="border-border bg-card space-y-3 rounded-lg border p-3 sm:p-4"
    >
      <h2 id={titleId} className="sr-only">
        Información y tarifas
      </h2>
      <FieldSet disabled={mutation.isPending} className="min-w-0 gap-3">
        <FieldLegend variant="label">Información pública</FieldLegend>
        {catalogFields.map(({ name, label, maxLength, placeholder }) => {
          const Control = name === 'name' ? Input : Textarea
          return (
            <PlatformField
              key={name}
              label={label}
              error={fieldError?.field === name ? fieldError.message : undefined}
            >
              {(control) => (
                <Control
                  {...control}
                  name={name}
                  value={values[name] ?? ''}
                  onChange={(event) => change(name, event.currentTarget.value)}
                  placeholder={placeholder}
                  required
                  maxLength={maxLength}
                />
              )}
            </PlatformField>
          )
        })}
      </FieldSet>
      <FieldSet disabled={mutation.isPending} className="min-w-0 gap-3">
        <FieldLegend variant="label">
          {rates[0]?.plan === 'scale' || rates[0]?.plan === 'standard'
            ? 'Precio base y precio por plaza'
            : 'Precios por capacidad'}
        </FieldLegend>
        {rates.map((rate) => {
          const name = priceField(rate.seats)
          return (
            <RateField
              key={name}
              rate={rate}
              value={values[name] ?? ''}
              error={fieldError?.field === name ? fieldError.message : undefined}
              onChange={(value) => change(name, value)}
            />
          )
        })}
        {rates[0]?.plan === 'scale' || rates[0]?.plan === 'standard' ? (
          <PlatformField
            label="Precio mensual por plaza · €/mes"
            hint={
              rates[0]?.plan === 'standard'
                ? 'Se suma por cada persona adicional; la primera está incluida en la cuota base.'
                : 'Se suma una vez por cada plaza Enterprise, incluidas las 16 iniciales.'
            }
            error={fieldError?.field === seatPriceField ? fieldError.message : undefined}
          >
            {(control) => (
              <Input
                {...control}
                name={seatPriceField}
                inputMode="decimal"
                placeholder="Ej. 3,00"
                required
                maxLength={8}
                value={values[seatPriceField] ?? ''}
                onChange={(event) => change(seatPriceField, event.currentTarget.value)}
              />
            )}
          </PlatformField>
        ) : null}
      </FieldSet>
      <div className="border-border space-y-2 border-t pt-3">
        {stale ? (
          <Alert variant="warning">
            <AlertDescription>
              El plan cambió desde que empezaste a editar. Tus cambios siguen visibles. Descártalos
              para editar la versión actual.
            </AlertDescription>
          </Alert>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="submit"
            isDisabled={!draft || stale || unavailable || mutation.isPending}
            aria-label={`Guardar plan: ${display.name}`}
          >
            Guardar plan
          </Button>
          {draft ? (
            <Button
              type="button"
              variant="outline"
              isDisabled={mutation.isPending}
              onPress={() => {
                setDraft(null)
                setValidation(null)
                mutation.reset()
              }}
            >
              Descartar cambios
            </Button>
          ) : null}
        </div>
        <PlatformFeedback
          action={{ ...mutation, error: mutation.error ?? (fieldError ? null : validation) }}
          success="Cambios publicados en la página de precios."
        />
      </div>
    </form>
  )
}

function RateField({
  rate,
  value,
  error,
  onChange,
}: {
  rate: CatalogRate
  value: string
  error: string | undefined
  onChange: (value: string) => void
}) {
  const cents = catalogMonthlyCents(value)
  return (
    <PlatformField
      label={
        rate.plan === 'scale' || rate.plan === 'standard'
          ? 'Precio base mensual · €/mes'
          : `${rate.seats === 1 ? '1 persona' : `Hasta ${rate.seats} personas`} · €/mes`
      }
      hint={
        cents === null
          ? 'El importe anual se calcula a partir del precio mensual.'
          : `${formatEuros(cents * 10)} al año`
      }
      error={error}
    >
      {(control) => (
        <Input
          {...control}
          name={priceField(rate.seats)}
          inputMode="decimal"
          placeholder="Ej. 34,90"
          required
          maxLength={8}
          value={value}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      )}
    </PlatformField>
  )
}
