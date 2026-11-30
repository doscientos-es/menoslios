import {
  Button,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
  Input,
} from '@doscientos/ui'
import { Plus } from '@phosphor-icons/react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useRef, useState, type FormEvent } from 'react'

import {
  billingCatalogQuery,
  catalogRateForCapacity,
  MAX_SCALE_PLAN_MEMBERS,
  catalogQuote,
  type CatalogRate,
  type Interval,
} from '@/features/billing'
import { isModuleIncludedInPlan, moduleCatalogQuery, modules } from '@/features/product-modules'
import { formatEuros } from '@/shared/domain/money'
import { useActionLock } from '@/shared/lib/use-action-lock'

import {
  createManualCompany,
  manualCompanyModes,
  updateManualCompany,
  type ManualCompanyAccess,
  type ManualCompanyFields,
  type ManualCompanyMode,
} from '../application/manual-company'
import type { PlatformCompany } from '../application/superadmin-queries'
import { PlatformField } from './platform-form-field'
import { PlatformLoading, PlatformMessage, platformPanelClass } from './platform-ui'

function madridToday() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format()
}

function usePlanForm(company?: PlatformCompany, access?: ManualCompanyAccess) {
  const [period, setPeriod] = useState<Interval>(
    company?.billing_interval === 'month' ? 'month' : 'year',
  )
  const [seats, setSeats] = useState(
    String(Math.max(access?.seats ?? 1, company?.member_count ?? 1)),
  )
  const [until, setUntil] = useState(access?.until ?? '')
  const [vat, setVat] = useState(access?.vat === 0 ? '0' : '21')
  return { period, seats, until, vat, setPeriod, setSeats, setUntil, setVat }
}
type PlanFormState = ReturnType<typeof usePlanForm>

function planInput(
  form: PlanFormState,
  mode: ManualCompanyMode,
  rates: CatalogRate[],
): ManualCompanyFields | null {
  const seats = Number(form.seats)
  if (!catalogRateForCapacity(rates, 'standard', seats)) return null
  if (mode === 'external' && (!form.until || form.until < madridToday())) return null
  return {
    p_plan: 'standard',
    p_period: form.period,
    p_seats: seats,
    p_until: mode === 'external' ? form.until : null,
    p_vat: Number(form.vat),
  }
}

const selectClass =
  'border-input bg-background focus-visible:ring-ring min-h-10 w-full rounded-md border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none'

function PlanFields({
  form,
  mode,
  rates,
  minSeats = 1,
}: {
  form: PlanFormState
  mode: ManualCompanyMode
  rates: CatalogRate[]
  minSeats?: number
}) {
  const rate = catalogRateForCapacity(rates, 'standard', Number(form.seats))
  const quote = rate ? catalogQuote(rate, form.period, Number(form.vat)) : null
  return (
    <>
      <PlatformField label="Plazas" hint="Incluye la cuenta administradora.">
        {(props) => (
          <Input
            {...props}
            type="number"
            min={minSeats}
            max={MAX_SCALE_PLAN_MEMBERS}
            step={1}
            required
            value={form.seats}
            onChange={(event) => form.setSeats(event.currentTarget.value)}
          />
        )}
      </PlatformField>
      <PlatformField label="Periodicidad">
        {(props) => (
          <select
            {...props}
            className={selectClass}
            value={form.period}
            onChange={(event) =>
              form.setPeriod(event.currentTarget.value === 'month' ? 'month' : 'year')
            }
          >
            <option value="year">Anual</option>
            <option value="month">Mensual</option>
          </select>
        )}
      </PlatformField>
      <PlatformField
        label="IVA de referencia"
        hint="No se emite ninguna factura desde este formulario."
      >
        {(props) => (
          <select
            {...props}
            className={selectClass}
            value={form.vat}
            onChange={(event) => form.setVat(event.currentTarget.value)}
          >
            <option value="21">21 %</option>
            <option value="0">0 %</option>
          </select>
        )}
      </PlatformField>
      {mode === 'external' ? (
        <PlatformField
          label="Acceso hasta"
          hint="Incluye ese día completo, en horario peninsular."
          className="sm:col-span-2"
        >
          {(props) => (
            <Input
              {...props}
              type="date"
              required
              min={madridToday()}
              value={form.until}
              onChange={(event) => form.setUntil(event.currentTarget.value)}
            />
          )}
        </PlatformField>
      ) : null}
      <output className="text-muted-foreground text-sm sm:col-span-2">
        {quote ? (
          <>
            Base de catálogo: {formatEuros(quote.net_cents)} sin IVA /{' '}
            {form.period === 'year' ? 'año' : 'mes'}. No se cobra en Menos Líos.
          </>
        ) : (
          'No hay una tarifa disponible para esas plazas.'
        )}
      </output>
    </>
  )
}

export function CreateManualCompanyDialog() {
  const [open, setOpen] = useState(false)
  const working = useRef(false)
  return (
    <DialogRoot
      open={open}
      onOpenChange={(next) => {
        if (next || !working.current) setOpen(next)
      }}
    >
      <DialogTrigger>
        <Plus aria-hidden="true" /> Crear empresa
      </DialogTrigger>
      <DialogContent className="app-dialog max-h-[90dvh] w-full overflow-y-auto">
        <DialogHeader className="pr-8">
          <DialogTitle>Crear empresa</DialogTitle>
          <DialogDescription>Alta manual sin pago ni invitación por correo.</DialogDescription>
        </DialogHeader>
        {open ? (
          <CreateManualCompanyForm
            close={() => setOpen(false)}
            onWorking={(value) => {
              working.current = value
            }}
          />
        ) : null}
      </DialogContent>
    </DialogRoot>
  )
}

function CreateManualCompanyForm({
  close,
  onWorking,
}: {
  close: () => void
  onWorking: (working: boolean) => void
}) {
  const navigate = useNavigate({ from: '/superadmin' })
  const cache = useQueryClient()
  const lock = useActionLock()
  const rates = useQuery(billingCatalogQuery)
  const moduleRates = useQuery(moduleCatalogQuery)
  const form = usePlanForm()
  const [name, setName] = useState('')
  const [owner, setOwner] = useState('')
  const [mode, setMode] = useState<ManualCompanyMode>('test')
  const [selected, setSelected] = useState<string[]>([])
  const [error, setError] = useState('')
  const [request] = useState(() => crypto.randomUUID())
  const mutation = useMutation({
    mutationFn: createManualCompany,
    onSuccess: async (tenantId) => {
      void cache.invalidateQueries({ queryKey: ['platform-companies'] })
      void cache.invalidateQueries({ queryKey: ['platform-overview'] })
      close()
      await navigate({ search: { empresa: tenantId } })
    },
    onSettled: () => {
      onWorking(false)
      lock.release()
    },
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const input = planInput(form, mode, rates.data ?? [])
    if (!input) {
      setError('Elige un número de plazas válido para el plan y revisa la fecha de acceso.')
      return
    }
    setError('')
    if (!lock.acquire()) return
    onWorking(true)
    mutation.mutate({
      ...input,
      p_request: request,
      p_name: name.trim(),
      p_owner_email: owner.trim(),
      p_mode: mode,
      p_modules: selected.filter((code) => available.some((rate) => rate.code === code)),
    })
  }
  const available = (moduleRates.data ?? []).filter(
    (rate) => !isModuleIncludedInPlan(rate.code, 'standard'),
  )
  if (rates.isError || moduleRates.isError)
    return (
      <PlatformMessage
        title="No se pudieron cargar los planes y módulos."
        onRetry={() => {
          void rates.refetch()
          void moduleRates.refetch()
        }}
      />
    )
  if (!rates.data || !moduleRates.data)
    return <PlatformLoading>Cargando planes y módulos…</PlatformLoading>
  return (
    <form className="space-y-4" onSubmit={submit}>
      <fieldset disabled={mutation.isPending} className="grid gap-3 sm:grid-cols-2">
        <PlatformField label="Nombre de la empresa">
          {(props) => (
            <Input
              {...props}
              autoComplete="organization"
              value={name}
              onChange={(event) => setName(event.currentTarget.value)}
              required
              maxLength={120}
            />
          )}
        </PlatformField>
        <PlatformField
          label="Email de la persona administradora"
          hint="Debe tener una cuenta de Menos Líos con correo verificado. No se envía una invitación."
        >
          {(props) => (
            <Input
              {...props}
              type="email"
              autoComplete="off"
              value={owner}
              onChange={(event) => setOwner(event.currentTarget.value)}
              required
              maxLength={254}
            />
          )}
        </PlatformField>
        <PlatformField
          label="Tipo de acceso"
          className="sm:col-span-2"
          hint={
            mode === 'external'
              ? 'Menos Líos no cobra ni renueva automáticamente. Puedes ampliar el acceso desde la ficha.'
              : 'Acceso sin cuotas ni renovación automática. Puedes cambiar el plan desde la ficha.'
          }
        >
          {(props) => (
            <select
              {...props}
              className={selectClass}
              value={mode}
              onChange={(event) => {
                const next = manualCompanyModes.find(
                  (entry) => entry.id === event.currentTarget.value,
                )
                if (next) setMode(next.id)
              }}
            >
              {manualCompanyModes.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.label}
                </option>
              ))}
            </select>
          )}
        </PlatformField>
        <PlanFields form={form} mode={mode} rates={rates.data} />
      </fieldset>
      {available.length ? (
        <fieldset disabled={mutation.isPending} className="space-y-2">
          <legend className="text-sm font-medium">Módulos adicionales sin cobro en la app</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {available.map(({ code }) => (
              <label key={code} className="flex min-h-8 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={selected.includes(code)}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked
                    setSelected((previous) =>
                      checked ? [...previous, code] : previous.filter((item) => item !== code),
                    )
                  }}
                />
                {modules[code].name}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      {error || mutation.isError ? (
        <p role="alert" className="text-destructive text-sm">
          {error || mutation.error?.message}
        </p>
      ) : null}
      <DialogFooter>
        <Button variant="outline" type="button" isDisabled={mutation.isPending} onPress={close}>
          Cancelar
        </Button>
        <Button type="submit" isPending={mutation.isPending}>
          Crear empresa
        </Button>
      </DialogFooter>
    </form>
  )
}

export function ManualCompanyAgreement({
  company,
  access,
}: {
  company: PlatformCompany
  access: ManualCompanyAccess
}) {
  const rates = useQuery(billingCatalogQuery)
  const cache = useQueryClient()
  const lock = useActionLock()
  const form = usePlanForm(company, access)
  const [expected, setExpected] = useState(access.updated_at)
  const legacy = company.plan !== 'standard' && company.plan !== 'trial'
  const [accepted, setAccepted] = useState(false)
  const [error, setError] = useState('')
  const mutation = useMutation({
    mutationFn: updateManualCompany,
    onSuccess: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: ['platform-company', company.id] }),
        cache.invalidateQueries({ queryKey: ['platform-manual-company', company.id] }),
        cache.invalidateQueries({ queryKey: ['platform-companies'] }),
        cache.invalidateQueries({ queryKey: ['platform-overview'] }),
        cache.invalidateQueries({ queryKey: ['platform-company-profile', company.id] }),
        cache.invalidateQueries({ queryKey: ['subscription', company.id] }),
        cache.invalidateQueries({ queryKey: ['tenant-access', company.id] }),
      ])
      const latest = cache.getQueryData<ManualCompanyAccess>([
        'platform-manual-company',
        company.id,
      ])
      if (latest) setExpected(latest.updated_at)
    },
    onSettled: () => lock.release(),
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const input = planInput(form, access.mode, rates.data ?? [])
    if (!input || input.p_seats < company.member_count || (legacy && !accepted)) {
      setError('Revisa las plazas, la vigencia y la confirmación del cambio.')
      return
    }
    setError('')
    if (!lock.acquire()) return
    mutation.mutate({ ...input, p_tenant: company.id, p_expected: expected })
  }
  return (
    <section
      className={`${platformPanelClass} space-y-3 p-4`}
      aria-labelledby="manual-company-agreement"
    >
      <h2 id="manual-company-agreement" className="font-semibold">
        Acceso gestionado por Superadmin
      </h2>
      <p className="text-muted-foreground text-sm">
        {access.mode === 'external'
          ? 'El pago se gestiona por fuera. Guardar no cobra ni genera ninguna factura.'
          : 'El acceso es gratuito. Guardar no inicia una suscripción automática.'}
      </p>
      {rates.isError ? (
        <PlatformMessage
          title="No se pudieron cargar los planes."
          onRetry={() => void rates.refetch()}
        />
      ) : rates.data ? (
        <form className="space-y-3" onSubmit={submit}>
          <fieldset disabled={mutation.isPending} className="grid gap-3 sm:grid-cols-2">
            <PlanFields
              form={form}
              mode={access.mode}
              rates={rates.data}
              minSeats={Math.max(1, company.member_count)}
            />
            {legacy ? (
              <label className="flex items-start gap-2 text-sm sm:col-span-2">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={accepted}
                  onChange={(event) => setAccepted(event.currentTarget.checked)}
                />
                Usar el catálogo actual. Revisa los módulos que estaban incluidos en el plan
                anterior.
              </label>
            ) : null}
          </fieldset>
          {error || mutation.isError ? (
            <p role="alert" className="text-destructive text-sm">
              {error || mutation.error?.message}
            </p>
          ) : null}
          <Button type="submit" isDisabled={legacy && !accepted} isPending={mutation.isPending}>
            Guardar acceso
          </Button>
          {mutation.isSuccess ? <output className="ml-2 text-sm">Acceso guardado.</output> : null}
        </form>
      ) : (
        <PlatformLoading>Cargando planes…</PlatformLoading>
      )}
    </section>
  )
}
