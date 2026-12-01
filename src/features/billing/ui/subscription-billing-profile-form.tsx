import { Button } from '@doscientos/ui'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'

import {
  billingProfileFields,
  billingProfileQuery,
  saveBillingProfile,
} from '../application/subscription-billing-profile'
import { subscriptionTaxQuery } from '../application/subscription-tax'
import {
  isDeclaredTerritory,
  subscriptionTerritories,
  subscriptionTerritoryOptions,
  suggestSubscriptionTerritory,
  type DeclaredSubscriptionTerritory,
} from '../domain/subscription-territory'

export function SubscriptionBillingProfileForm({
  tenantId,
  onChange,
  onSaved,
}: {
  tenantId: string
  onChange?: () => void
  onSaved?: () => void
}) {
  const profile = useQuery(billingProfileQuery(tenantId))
  const queryClient = useQueryClient()
  const [postalDraft, setPostalDraft] = useState<string>()
  const [territoryDraft, setTerritoryDraft] = useState<DeclaredSubscriptionTerritory | ''>()
  const descriptionId = useId()
  const postalCode = postalDraft ?? profile.data?.postal_code ?? ''
  const suggested = suggestSubscriptionTerritory(postalCode)
  const selected = territoryDraft ?? profile.data?.declared_territory ?? suggested ?? ''
  const disagrees = Boolean(suggested && selected && suggested !== selected)
  const save = useMutation({
    mutationFn: (form: FormData) => saveBillingProfile(tenantId, form),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries(billingProfileQuery(tenantId)),
        queryClient.invalidateQueries(subscriptionTaxQuery(tenantId)),
      ])
      onSaved?.()
    },
  })

  return (
    <details
      className="border-border space-y-3 rounded-lg border p-4"
      open={!profile.data?.declared_territory}
    >
      <summary className="cursor-pointer text-sm font-semibold">
        Datos fiscales de la suscripción
      </summary>
      <p className="text-muted-foreground text-xs">
        Indica la dirección fiscal y confirma el territorio de la suscripción. No cambia las
        facturas que emites a tus clientes.
      </p>
      {profile.isPending ? <output className="block">Cargando datos fiscales…</output> : null}
      {profile.isError ? (
        <Button variant="outline" onPress={() => void profile.refetch()}>
          Reintentar carga
        </Button>
      ) : null}
      {profile.isSuccess ? (
        <form
          className="grid gap-3 sm:grid-cols-2"
          onChange={() => {
            save.reset()
            onChange?.()
          }}
          onSubmit={(event) => {
            event.preventDefault()
            onChange?.()
            save.mutate(new FormData(event.currentTarget))
          }}
        >
          {billingProfileFields.map((field) => (
            <label key={field.name} className="grid gap-1 text-sm">
              {field.label}
              <input
                className="border-input bg-background min-h-11 rounded-md border px-2 py-1.5"
                name={field.name}
                type={field.name === 'email' ? 'email' : 'text'}
                pattern={'pattern' in field ? field.pattern : undefined}
                inputMode={field.name === 'postal_code' ? 'numeric' : undefined}
                autoComplete={field.name === 'postal_code' ? 'postal-code' : undefined}
                value={field.name === 'postal_code' ? postalCode : undefined}
                defaultValue={field.name === 'postal_code' ? undefined : profile.data?.[field.name]}
                onChange={
                  field.name === 'postal_code'
                    ? (event) => setPostalDraft(event.currentTarget.value)
                    : undefined
                }
                maxLength={field.length}
                disabled={save.isPending}
                required
              />
            </label>
          ))}
          <div className="grid gap-1 sm:col-span-2">
            <label className="grid gap-1 text-sm">
              Territorio fiscal
              <select
                className="border-input bg-background min-h-11 rounded-md border px-2 py-1.5"
                name="declared_territory"
                value={selected}
                onChange={(event) => {
                  const value = event.currentTarget.value
                  setTerritoryDraft(isDeclaredTerritory(value) ? value : '')
                }}
                aria-describedby={descriptionId}
                disabled={save.isPending}
                required
              >
                <option value="">Elige un territorio</option>
                {subscriptionTerritoryOptions.map(([value, name]) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <p id={descriptionId} className="text-muted-foreground text-sm" aria-live="polite">
              {disagrees && suggested
                ? `El código postal corresponde a ${subscriptionTerritories[suggested]}. Puedes guardar tu elección, pero revisaremos los datos antes de cobrar.`
                : suggested
                  ? `Sugerencia según el código postal: ${subscriptionTerritories[suggested]}.`
                  : 'Introduce el código postal para ver una sugerencia.'}
            </p>
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Button type="submit" isDisabled={save.isPending}>
              {save.isPending ? 'Guardando…' : 'Guardar datos fiscales'}
            </Button>
            {save.isError ? <p role="alert">{save.error.message}</p> : null}
            {save.isSuccess ? <output className="block">Datos fiscales guardados.</output> : null}
          </div>
        </form>
      ) : null}
    </details>
  )
}
