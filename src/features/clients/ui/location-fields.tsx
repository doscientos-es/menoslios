import { CaretDownIcon } from '@phosphor-icons/react'
import { useEffect, useRef } from 'react'

import { fieldIcons } from '@/shared/ui/field-icons'
import { SelectField, TextField, TextareaField } from '@/shared/ui/form'

import {
  locationKinds,
  type LocationField,
  parseLocationCoordinates,
  type LocationInput,
} from '../domain/client-location'
import { openingScheduleError } from '../domain/location-opening-schedule'
import { LocationCoordinateSearch } from './location-coordinate-search'
import { LocationOpeningScheduleEditor } from './location-opening-schedule-editor'

export function LocationFields({
  value,
  onChange,
  serviceLocationOnly = false,
  nameLabel = 'Nombre del centro',
  showUsage = true,
  showClientDetails = true,
  errors = {},
}: {
  value: LocationInput
  onChange: (value: LocationInput) => void
  serviceLocationOnly?: boolean
  nameLabel?: string
  showUsage?: boolean
  showClientDetails?: boolean
  /** Messages to show under each field after a failed save. */
  errors?: Partial<Record<LocationField, string>> | undefined
}) {
  const set = (key: keyof LocationInput) => (next: string) => onChange({ ...value, [key]: next })
  const moreInfo = useRef<HTMLDetailsElement>(null)
  const coordinateError =
    errors.coordinates ??
    (parseLocationCoordinates(value.coordinates) === null
      ? 'Introduce una latitud y una longitud válidas.'
      : undefined)
  const scheduleError = openingScheduleError(value.opening_schedule)
  useEffect(() => {
    if ((coordinateError || scheduleError) && moreInfo.current) moreInfo.current.open = true
  }, [coordinateError, scheduleError])

  return (
    <div className="col-span-full min-w-0 space-y-4">
      <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <TextField
          label={nameLabel}
          value={value.name}
          onChange={set('name')}
          placeholder="Ej. Sede principal"
          maxLength={160}
          required
          className="sm:col-span-2"
          icon={fieldIcons.building}
          error={errors.name}
        />
        {showClientDetails ? (
          <>
            <TextField
              label="Dirección del centro"
              value={value.address}
              onChange={set('address')}
              placeholder="Calle y número"
              autoComplete="address-line1"
              maxLength={500}
              required
              className="sm:col-span-2"
              icon={fieldIcons.pin}
              error={errors.address}
            />
            <TextField
              label="Ciudad"
              value={value.city}
              onChange={set('city')}
              placeholder="Municipio"
              autoComplete="address-level2"
            />
            <TextField
              label="Código postal"
              value={value.postal_code}
              onChange={set('postal_code')}
              placeholder="Código postal"
              autoComplete="postal-code"
            />
          </>
        ) : null}
      </div>
      <details ref={moreInfo} className="group border-border border-t pt-2">
        <summary className="hover:bg-muted focus-visible:ring-ring flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-2 text-sm font-medium outline-none focus-visible:ring-2 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">Añadir más información</span>
          {coordinateError || scheduleError ? (
            <span className="text-destructive text-xs">Revisa estos datos</span>
          ) : null}
          <CaretDownIcon
            aria-hidden="true"
            className="text-muted-foreground size-4 shrink-0 group-open:rotate-180"
          />
        </summary>
        <div className="mt-3 grid min-w-0 gap-4 sm:grid-cols-2">
          {showUsage ? (
            <SelectField
              label="Uso"
              value={value.kind}
              options={
                serviceLocationOnly
                  ? locationKinds.filter(({ value }) => value !== 'billing')
                  : locationKinds
              }
              onChange={set('kind')}
            />
          ) : null}
          {showClientDetails ? (
            <TextField
              label="Contacto operativo del centro"
              value={value.operational_contact}
              onChange={set('operational_contact')}
              placeholder="Nombre, teléfono o correo"
              maxLength={1000}
            />
          ) : null}
          <TextField
            label="Coordenadas del centro"
            value={value.coordinates}
            onChange={set('coordinates')}
            placeholder="35.2923, -2.9381"
            helper="Latitud y longitud, separadas por una coma."
            error={coordinateError}
            className="sm:col-span-2"
          />
          <LocationCoordinateSearch address={value} onSelect={set('coordinates')} />
          <TextareaField
            label="Horario del centro"
            value={value.opening_hours}
            onChange={set('opening_hours')}
            placeholder="Lunes a viernes, 8:00–18:00"
            maxLength={2000}
            className="sm:col-span-2"
          />
          <LocationOpeningScheduleEditor
            value={value.opening_schedule}
            onChange={(opening_schedule) => onChange({ ...value, opening_schedule })}
          />
          <TextareaField
            label="Acceso al centro"
            value={value.access_notes}
            onChange={set('access_notes')}
            placeholder="Llaves, acceso, horarios"
            maxLength={2000}
          />
          <TextareaField
            label="Observaciones del centro"
            value={value.notes}
            onChange={set('notes')}
            placeholder="Indicaciones"
            maxLength={2000}
          />
          <label className="flex min-h-11 items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              className="size-4"
              checked={value.active}
              onChange={(event) => onChange({ ...value, active: event.target.checked })}
            />
            Centro activo
          </label>
        </div>
      </details>
    </div>
  )
}
