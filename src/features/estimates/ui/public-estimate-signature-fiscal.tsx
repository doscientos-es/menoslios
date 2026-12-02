import type { PublicFiscalData, PublicFiscalField } from '../application/public-estimate-actions'

const fiscalFields = {
  name: {
    label: 'Nombre fiscal o razón social',
    autoComplete: 'section-fiscal organization',
    max: 160,
  },
  taxId: { label: 'NIF o identificador fiscal', max: 60 },
  address: {
    label: 'Dirección fiscal',
    autoComplete: 'section-fiscal billing street-address',
    max: 500,
  },
  postalCode: {
    label: 'Código postal',
    autoComplete: 'section-fiscal billing postal-code',
    max: 32,
  },
  city: { label: 'Localidad', autoComplete: 'section-fiscal billing address-level2', max: 160 },
} satisfies Record<PublicFiscalField, { label: string; autoComplete?: string; max: number }>

/** No payload for complete records; null signals missing or invalid input. */
export function fiscalDataForSigning(
  requirements: readonly PublicFiscalField[],
  values: PublicFiscalData,
): PublicFiscalData | null | undefined {
  if (!requirements.length) return undefined
  const fiscal: PublicFiscalData = {}
  for (const field of requirements) {
    const value = values[field]?.trim()
    if (!value || value.length > fiscalFields[field].max) return null
    fiscal[field] = value
  }
  return fiscal
}

export function PublicEstimateFiscalFields({
  requirements,
  values,
  disabled,
  onChange,
}: {
  requirements: readonly PublicFiscalField[]
  values: PublicFiscalData
  disabled: boolean
  onChange: (field: PublicFiscalField, value: string) => void
}) {
  if (!requirements.length) return null

  return (
    <fieldset disabled={disabled} className="space-y-3 rounded-lg border p-4">
      <legend className="px-1 text-sm font-medium">Datos de facturación</legend>
      <p className="text-muted-foreground text-sm">
        Completa estos datos antes de firmar. Se guardarán al aceptar el presupuesto.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {requirements.map((field) => {
          const info = fiscalFields[field]
          return (
            <label
              key={field}
              className={
                field === 'address' ? 'grid gap-1 text-sm sm:col-span-2' : 'grid gap-1 text-sm'
              }
            >
              <span>{info.label}</span>
              <input
                required
                name={field}
                type="text"
                autoComplete={'autoComplete' in info ? info.autoComplete : 'off'}
                maxLength={info.max}
                value={values[field] ?? ''}
                onChange={(event) => onChange(field, event.currentTarget.value)}
                className="border-input bg-background min-h-11 w-full rounded-md border px-3 py-2"
              />
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
