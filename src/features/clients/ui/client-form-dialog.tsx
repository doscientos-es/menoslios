import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
} from '@doscientos/ui'
import { useQuery } from '@tanstack/react-query'
import { Link, useBlocker } from '@tanstack/react-router'
import { useEffect, useRef, useState, type RefObject } from 'react'

import { useSession } from '@/features/auth'
import { formLimits } from '@/shared/domain/form-limits'
import type { Client } from '@/shared/domain/types'
import { synchronizeStoreSaves, useTenantData } from '@/shared/store/store'
import { fieldIcons } from '@/shared/ui/field-icons'
import { SelectField, TextField, TextareaField } from '@/shared/ui/form'
import { FormDrawer } from '@/shared/ui/form-drawer'

import { createClient, updateClient, type ClientInput } from '../application/client-actions'
import {
  mergeClientAssistantValues,
  type ClientAssistantValues,
} from '../application/client-assistant'
import { findPotentialClientDuplicates } from '../application/client-duplicates'
import { clientTypesQuery } from '../application/client-types'
import { validateClientIdentifiers } from '../domain/client-identifiers'
import { locationInputIssues } from '../domain/client-location'
import { ClientLocationsEditor } from './client-locations-editor'
import { NewClientTypeInline } from './new-client-type-inline'
import { useClientLocations } from './use-client-locations'

const empty: ClientInput = {
  name: '',
  kind: '',
  taxId: '',
  email: '',
  phone: '',
  address: '',
  billingAddress: '',
  billingPostalCode: '',
  billingCity: '',
  notes: '',
}

type Props = {
  open: boolean
  /** Client being edited. Leave out to create a new one. */
  client?: Client | null
  initialValues?: Partial<ClientInput>
  assistantValues?: ClientAssistantValues | undefined
  assistantStreaming?: boolean
  onStopAssistant?: (() => void) | undefined
  onClose: () => void
  /** Called with the id of the client that was created or edited. */
  onSaved?: (clientId: string) => void
}

/** Create/edit client dialog, reusable from any page (e.g. while writing an estimate). */
export function ClientFormDialog({ open, ...rest }: Props) {
  return open ? <ClientForm {...rest} variant="dialog" /> : null
}

export function ClientForm({
  client,
  initialValues,
  assistantValues,
  assistantStreaming = false,
  onStopAssistant,
  onClose,
  onSaved,
  variant,
}: Omit<Props, 'open'> & { variant: 'dialog' | 'page' }) {
  const { clients, tenant } = useTenantData()
  const types = useQuery(clientTypesQuery(tenant.id))
  const session = useSession()
  const locations = useClientLocations(tenant.id, client?.id)
  const { locations: locationDrafts, setLocations } = locations
  const [form, setForm] = useState<ClientInput>(() =>
    client
      ? {
          name: client.name,
          kind: client.kind ?? '',
          taxId: client.taxId,
          email: client.email,
          phone: client.phone,
          address: client.address,
          billingAddress: client.billingAddress ?? '',
          billingPostalCode: client.billingPostalCode ?? '',
          billingCity: client.billingCity ?? '',
          notes: client.notes,
          ...initialValues,
        }
      : { ...empty, ...initialValues },
  )
  const currentForm = useRef(form)
  const editedFields = useRef(new Set<keyof ClientInput>())
  const [initialForm] = useState(() =>
    JSON.stringify(
      client
        ? {
            name: client.name,
            kind: client.kind ?? '',
            taxId: client.taxId,
            email: client.email,
            phone: client.phone,
            address: client.address,
            billingAddress: client.billingAddress ?? '',
            billingPostalCode: client.billingPostalCode ?? '',
            billingCity: client.billingCity ?? '',
            notes: client.notes,
          }
        : form,
    ),
  )
  const saved = useRef(false)
  const savedClientId = useRef(client?.id)
  const [persistedClientId, setPersistedClientId] = useState(client?.id)
  const saving = useRef(false)
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof ClientInput, string>>>({})
  const [validationAttempt, setValidationAttempt] = useState(0)
  const [showLocationErrors, setShowLocationErrors] = useState(false)
  const fieldsRoot = useRef<HTMLDivElement>(null)
  const set = (key: keyof ClientInput) => (value: string) => {
    editedFields.current.add(key)
    saved.current = false
    const next = { ...currentForm.current, [key]: value }
    currentForm.current = next
    setForm(next)
    setFieldErrors((current) => (current[key] ? { ...current, [key]: undefined } : current))
    const clientContact = [next.name, next.phone, next.email].filter(Boolean).join(' · ')
    if (locationDrafts.some(({ original, usesClientDetails }) => !original && usesClientDetails)) {
      setLocations(
        locationDrafts.map((draft) =>
          !draft.original && draft.usesClientDetails
            ? {
                ...draft,
                input: {
                  ...draft.input,
                  address: next.address,
                  operational_contact: clientContact,
                },
              }
            : draft,
        ),
      )
    }
  }
  useEffect(() => {
    if (client || !assistantValues || saving.current) return
    const next = mergeClientAssistantValues(
      currentForm.current,
      assistantValues,
      editedFields.current,
    )
    if (next === currentForm.current) return
    saved.current = false
    currentForm.current = next
    setForm(next)
    const contact = [next.name, next.phone, next.email].filter(Boolean).join(' · ')
    if (locationDrafts.some(({ original, usesClientDetails }) => !original && usesClientDetails)) {
      setLocations(
        locationDrafts.map((draft) =>
          !draft.original && draft.usesClientDetails
            ? {
                ...draft,
                input: { ...draft.input, address: next.address, operational_contact: contact },
              }
            : draft,
        ),
      )
    }
  }, [assistantValues, client, locationDrafts, setLocations])
  useEffect(() => {
    if (!validationAttempt) return
    const firstInvalid = (['name', 'kind', 'taxId', 'phone', 'email', 'address'] as const).find(
      (key) => fieldErrors[key],
    )
    // Without a problem in the client data, the first one is in a work centre.
    const selector = !firstInvalid
      ? '[aria-invalid="true"]'
      : firstInvalid === 'kind'
        ? '[aria-label="Tipo de cliente"]'
        : `[name="${firstInvalid}"]`
    const control = fieldsRoot.current?.querySelector<HTMLElement>(selector)
    control?.scrollIntoView({ block: 'center', behavior: 'auto' })
    control?.focus({ preventScroll: true })
  }, [fieldErrors, validationAttempt])
  const duplicates = findPotentialClientDuplicates(form, clients, tenant.id, persistedClientId)
  const isDirty =
    JSON.stringify(form) !== initialForm ||
    locations.isDirty ||
    Boolean(!client && persistedClientId)
  const selectedKind = form.kind || types.data?.[0]?.value || ''
  const validKind = types.isSuccess && types.data.some((item) => item.value === selectedKind)

  async function save() {
    if (saved.current || saving.current || assistantStreaming) return
    const clean = Object.fromEntries(
      Object.entries(form).map(([key, value]) => [key, value.trim()]),
    ) as ClientInput
    const errors: Partial<Record<keyof ClientInput, string>> = validateClientIdentifiers(clean)
    if (!clean.name) errors.name = 'Escribe el nombre del cliente.'
    else if (clean.name.length > formLimits.clientName)
      errors.name = `El nombre no puede superar ${formLimits.clientName} caracteres.`
    if (!validKind) errors.kind = 'Selecciona un tipo de cliente disponible.'
    // New centres that reuse the client's address need that address to exist.
    if (
      !clean.address &&
      locationDrafts.some(
        (draft) =>
          !draft.original && draft.usesClientDetails && locationInputIssues(draft.input).address,
      )
    )
      errors.address = 'Escribe la dirección: los centros nuevos usan la del cliente.'
    if (Object.keys(errors).length || locations.invalid) {
      setFieldErrors(errors)
      setShowLocationErrors(true)
      setValidationAttempt((attempt) => attempt + 1)
      return
    }
    setFieldErrors({})
    clean.kind = selectedKind
    saving.current = true
    setIsSaving(true)
    setSaveError('')
    try {
      if (savedClientId.current) updateClient(savedClientId.current, clean)
      else {
        savedClientId.current = createClient(clean)
        setPersistedClientId(savedClientId.current)
      }
      // A centre cannot be inserted until its client really exists in Postgres.
      await synchronizeStoreSaves()
      await locations.save(savedClientId.current)
      saved.current = true
      onSaved?.(savedClientId.current)
      if (variant === 'dialog' || !onSaved) onClose()
    } catch (error) {
      setSaveError(
        `No se han guardado todos los cambios. ${error instanceof Error ? error.message : 'Inténtalo de nuevo.'} Puedes reintentar sin duplicar el cliente ni los centros guardados.`,
      )
    } finally {
      saving.current = false
      setIsSaving(false)
    }
  }

  const sectionLayout =
    variant === 'page'
      ? 'grid min-w-0 items-start gap-4 py-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-8'
      : 'grid min-w-0 gap-4 py-5'
  const fields = (
    <div
      ref={fieldsRoot}
      className={
        variant === 'page'
          ? 'border-border bg-card divide-border divide-y rounded-lg border px-4 sm:px-6'
          : 'divide-border divide-y'
      }
    >
      {assistantStreaming ? (
        <div className="bg-muted flex items-center justify-between gap-3 rounded-lg p-3 text-sm">
          <output>El asistente está rellenando los datos. Puedes editarlos.</output>
          {onStopAssistant ? (
            <Button type="button" variant="outline" onPress={onStopAssistant}>
              Detener
            </Button>
          ) : null}
        </div>
      ) : null}
      <section className={sectionLayout} aria-labelledby="client-identity-title">
        <div>
          <h2 id="client-identity-title" className="text-base font-semibold">
            Datos del cliente
          </h2>
          <p className="text-muted-foreground mt-1 text-sm leading-5">
            El nombre aparecerá en presupuestos y facturas.
          </p>
        </div>
        <div className="grid min-w-0 gap-4">
          <TextField
            label="Nombre"
            minLength={1}
            maxLength={formLimits.clientName}
            required
            showCount
            placeholder="Ej. Marta Soler"
            icon={fieldIcons.user}
            value={form.name}
            name="name"
            error={fieldErrors.name}
            onChange={set('name')}
          />
          <SelectField
            label="Tipo de cliente"
            value={selectedKind}
            options={(types.data ?? []).map(({ value, label }) => ({ value, label }))}
            isDisabled={!types.isSuccess || !types.data.length}
            error={fieldErrors.kind}
            onChange={set('kind')}
          />
          {types.isError ? (
            <p role="alert" className="text-destructive text-sm">
              No se pudieron cargar los tipos de cliente.
            </p>
          ) : null}
          {types.isSuccess && !validKind ? (
            <p className="text-muted-foreground text-sm">
              Selecciona un tipo disponible o crea uno nuevo.
            </p>
          ) : null}
          {types.isSuccess && session?.role === 'admin' ? (
            <NewClientTypeInline tenantId={tenant.id} types={types.data} onCreated={set('kind')} />
          ) : null}
          <TextField
            label="NIF / CIF"
            maxLength={formLimits.taxId}
            placeholder="12345678Z"
            icon={fieldIcons.id}
            helper="Opcional. Necesario para facturar."
            value={form.taxId}
            name="taxId"
            error={fieldErrors.taxId}
            onChange={set('taxId')}
          />
        </div>
      </section>
      <section className={sectionLayout} aria-labelledby="client-contact-title">
        <div>
          <h2 id="client-contact-title" className="text-base font-semibold">
            Contacto
          </h2>
          <p className="text-muted-foreground mt-1 text-sm leading-5">
            Indica cómo contactar con el cliente.
          </p>
        </div>
        <div className="grid min-w-0 gap-4">
          <TextField
            label="Teléfono"
            autoComplete="tel"
            maxLength={formLimits.phone}
            type="tel"
            name="phone"
            placeholder="600 000 000"
            icon={fieldIcons.phone}
            helper="Se usa para enviar por WhatsApp."
            value={form.phone}
            error={fieldErrors.phone}
            onChange={set('phone')}
          />
          <TextField
            label="Email"
            maxLength={formLimits.email}
            type="text"
            inputMode="email"
            name="email"
            autoComplete="email"
            placeholder="cliente@ejemplo.com"
            icon={fieldIcons.mail}
            helper="Aquí se envían presupuestos y facturas."
            value={form.email}
            error={fieldErrors.email}
            onChange={set('email')}
          />
          {duplicates.length ? (
            <div
              aria-live="polite"
              className="border-warning/40 bg-warning/5 mt-4 rounded-lg border p-3 text-sm"
            >
              <p className="font-medium">Coincidencias para revisar</p>
              <ul className="mt-1 list-inside list-disc">
                {duplicates.map(({ client: match, reasons }) => (
                  <li key={match.id}>
                    <Link
                      to="/clientes/$clientId"
                      params={{ clientId: match.id }}
                      className="text-primary break-words underline"
                    >
                      {match.name}
                    </Link>{' '}
                    ({reasons.join(', ')}){match.archivedAt ? ' · archivado' : ''}
                  </li>
                ))}
              </ul>
              <p className="text-muted-foreground mt-1">
                Un teléfono o email puede pertenecer a varias fichas. Puedes continuar tras revisar
                los datos.
              </p>
            </div>
          ) : null}
        </div>
      </section>
      <section className={sectionLayout} aria-labelledby="client-address-title">
        <div>
          <h2 id="client-address-title" className="text-base font-semibold">
            Direcciones y notas
          </h2>
          <p className="text-muted-foreground mt-1 text-sm leading-5">
            Ubicación principal, facturación y observaciones.
          </p>
        </div>
        <div className="grid min-w-0 gap-4">
          <TextField
            label="Dirección principal de servicio"
            maxLength={formLimits.address}
            placeholder="C/ Mayor 12, 2º, Barcelona"
            icon={fieldIcons.pin}
            value={form.address}
            name="address"
            error={fieldErrors.address}
            onChange={set('address')}
          />
          <TextField
            label="Dirección de facturación"
            maxLength={500}
            placeholder="Si es distinta de la ubicación de servicio"
            icon={fieldIcons.pin}
            value={form.billingAddress ?? ''}
            onChange={set('billingAddress')}
          />
          <div className="@container">
            <div className="grid gap-4 @sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <TextField
                label="Código postal fiscal"
                placeholder="Ej. 08300"
                maxLength={32}
                value={form.billingPostalCode ?? ''}
                onChange={set('billingPostalCode')}
              />
              <TextField
                label="Localidad fiscal"
                placeholder="Ej. Mataró"
                maxLength={160}
                value={form.billingCity ?? ''}
                onChange={set('billingCity')}
              />
            </div>
          </div>
          <TextareaField
            label="Notas"
            maxLength={formLimits.notes}
            placeholder="Preferencias, horarios, observaciones…"
            value={form.notes}
            onChange={set('notes')}
          />
        </div>
      </section>
      {client && locations.query.isPending ? <output>Cargando centros del cliente…</output> : null}
      {client && locations.query.isError ? (
        <div role="alert" className="border-destructive rounded-lg border p-4 text-sm">
          No se pudieron cargar los centros del cliente.
          <Button type="button" variant="outline" onPress={() => void locations.query.refetch()}>
            Reintentar
          </Button>
        </div>
      ) : !client || locations.query.isSuccess ? (
        <ClientLocationsEditor
          locations={locations.locations}
          onChange={locations.setLocations}
          clientAddress={form.address}
          clientContact={[form.name, form.phone, form.email].filter(Boolean).join(' · ')}
          showErrors={showLocationErrors}
        />
      ) : null}
    </div>
  )
  if (variant === 'page') {
    return (
      <form
        className="mx-auto grid w-full max-w-5xl grid-cols-1 gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <ClientPageNavigationGuard isDirty={isDirty} saved={saved} saving={saving} />
        <fieldset disabled={isSaving} className="min-w-0">
          {fields}
        </fieldset>
        {saveError ? (
          <p role="alert" className="text-destructive text-sm">
            {saveError}
          </p>
        ) : null}
        <div className="grid grid-cols-2 gap-3 sm:flex sm:justify-end">
          <Button type="button" variant="outline" onPress={onClose} isDisabled={isSaving}>
            Cancelar
          </Button>
          <Button type="submit" isDisabled={assistantStreaming || isSaving}>
            {isSaving ? 'Guardando…' : client ? 'Guardar cambios' : 'Crear cliente'}
          </Button>
        </div>
      </form>
    )
  }

  return (
    <FormDrawer
      open
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      title={client ? 'Editar cliente' : 'Nuevo cliente'}
      description="Estos datos aparecen en tus presupuestos."
      submitLabel={client ? 'Guardar cambios' : 'Crear cliente'}
      submitDisabled={assistantStreaming}
      isSubmitting={isSaving}
      isDirty={isDirty}
      onSubmit={() => void save()}
    >
      <div>{fields}</div>
      {saveError ? (
        <p role="alert" className="text-destructive text-sm">
          {saveError}
        </p>
      ) : null}
    </FormDrawer>
  )
}

function ClientPageNavigationGuard({
  isDirty,
  saved,
  saving,
}: {
  isDirty: boolean
  saved: RefObject<boolean>
  saving: RefObject<boolean>
}) {
  const blocker = useBlocker({
    shouldBlockFn: () => !saved.current && (saving.current || isDirty),
    enableBeforeUnload: () => !saved.current && (saving.current || isDirty),
    withResolver: true,
  })
  // While a save is in flight the navigation is held silently; the user retries
  // once it settles. The dialog only asks about unsaved changes.
  if (blocker.status !== 'blocked' || saving.current) return null
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) blocker.reset()
      }}
    >
      <AlertDialogContent size="sm" className="app-dialog--alert">
        <AlertDialogHeader>
          <AlertDialogTitle>¿Descartar los cambios?</AlertDialogTitle>
          <AlertDialogDescription>
            Este cliente todavía no está guardado. ¿Quieres descartarlo?
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <Button variant="outline" onPress={() => blocker.reset()}>
            Seguir editando
          </Button>
          <Button variant="destructive" onPress={() => blocker.proceed()}>
            Descartar cliente
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
