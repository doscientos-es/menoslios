import { Button, Input } from '@doscientos/ui'
import { CheckCircle, MagnifyingGlass, Users } from '@phosphor-icons/react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { formLimits } from '@/shared/domain/form-limits'
import { getSaveStatus, refreshStore } from '@/shared/store/store'

import {
  browseContacts,
  closeContacts,
  GoogleContactsError,
  importContacts,
  previewContacts,
} from '../application/google-contacts-api'
import {
  contactsSelectionLimit,
  matchesGoogleContact,
  type GoogleContact,
} from '../domain/google-contacts'

const errorDescription = (error: unknown) =>
  error instanceof GoogleContactsError
    ? error.message
    : 'No se pudo completar la operación. Inténtalo de nuevo.'
const pageSize = 50

export function GoogleContactsPicker({
  tenantId,
  onEnd,
  onBusyChange,
}: {
  tenantId: string
  onEnd: () => void
  onBusyChange?: (busy: boolean) => void
}) {
  const [contacts, setContacts] = useState<GoogleContact[]>([])
  const [nextPage, setNextPage] = useState<string | undefined>()
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [retry, setRetry] = useState(0)
  const [search, setSearch] = useState('')
  const [onlySelected, setOnlySelected] = useState(false)
  const [visibleCount, setVisibleCount] = useState(pageSize)
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set())
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof previewContacts>> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [requiresConnect, setRequiresConnect] = useState(false)
  const [created, setCreated] = useState<number | null>(null)
  const lock = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)

  function reportError(cause: unknown) {
    setError(errorDescription(cause))
    if (cause instanceof GoogleContactsError && cause.code === 'session_expired')
      setRequiresConnect(true)
  }

  useEffect(() => {
    if (loaded || preview || created !== null) return
    const abort = new AbortController()
    async function load() {
      setLoading(true)
      let token = nextPage
      try {
        do {
          const page = await browseContacts(tenantId, token, abort.signal)
          if (abort.signal.aborted) return
          setContacts((current) => {
            const merged = new Map(current.map((contact) => [contact.id, contact]))
            page.contacts.forEach((contact) => merged.set(contact.id, contact))
            return [...merged.values()]
          })
          token = page.nextPage ?? undefined
          setNextPage(token)
        } while (token)
        setLoaded(true)
      } catch (cause) {
        if (!abort.signal.aborted) reportError(cause)
      } finally {
        if (!abort.signal.aborted) setLoading(false)
      }
    }
    void load()
    return () => abort.abort()
    // The effect resumes from the last successful page only after an explicit retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, retry, loaded, preview, created])

  const filtered = useMemo(() => {
    return contacts.filter((contact) => {
      if (onlySelected && !selected.has(contact.id)) return false
      return matchesGoogleContact(contact, search)
    })
  }, [contacts, search, onlySelected, selected])
  const visible = filtered.slice(0, visibleCount)
  const selectedVisible = visible.filter((contact) => selected.has(contact.id)).length

  function toggle(id: string, checked: boolean) {
    setSelected((current) => {
      const next = new Set(current)
      if (!checked) next.delete(id)
      else if (next.size < contactsSelectionLimit) next.add(id)
      return next
    })
  }

  async function run(operation: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    onBusyChange?.(true)
    setError(null)
    try {
      await operation()
    } catch (cause) {
      reportError(cause)
    } finally {
      lock.current = false
      setBusy(false)
      onBusyChange?.(false)
    }
  }

  function review() {
    void run(async () => {
      setPreview(await previewContacts(tenantId, [...selected]))
      requestAnimationFrame(() => heading.current?.focus())
    })
  }

  function confirm() {
    if (!preview) return
    void run(async () => {
      if (getSaveStatus().state !== 'saved') {
        setError('Guarda primero los cambios pendientes de la empresa y vuelve a intentarlo.')
        return
      }
      try {
        const result = await importContacts(tenantId, [...selected], preview.snapshot)
        setCreated(result.created)
        setPreview(null)
        setSelected(new Set())
        await refreshStore()
      } catch (cause) {
        if (
          cause instanceof GoogleContactsError &&
          ['preview_changed', 'selection_missing'].includes(cause.code)
        )
          setPreview(null)
        throw cause
      }
    })
  }

  function close() {
    void run(async () => {
      await closeContacts(tenantId)
      onEnd()
    })
  }
  const ready = preview?.rows.filter((contact) => contact.status === 'ready').length ?? 0

  return (
    <section aria-labelledby="google-contacts-heading" className="space-y-5">
      <div className="flex items-start gap-3">
        <span className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-xl">
          <Users size={21} />
        </span>
        <div>
          <h3
            id="google-contacts-heading"
            ref={heading}
            tabIndex={-1}
            className="text-lg font-semibold"
          >
            {created !== null
              ? 'Importación completada'
              : preview
                ? 'Revisa tus nuevos clientes'
                : 'Elige tus contactos'}
          </h3>
          <p className="text-muted-foreground text-sm">
            {preview
              ? 'Comprueba los datos antes de crear las fichas.'
              : 'Busca y selecciona los contactos que quieras añadir a esta empresa.'}
          </p>
        </div>
      </div>
      {created !== null ? (
        <div className="bg-primary/5 rounded-xl border p-5">
          <CheckCircle size={26} className="text-primary mb-2" />
          <output className="block font-medium">
            {created === 1 ? 'Se ha creado 1 cliente.' : `Se han creado ${created} clientes.`}
          </output>
          <Button className="mt-4" onPress={onEnd}>
            Terminar
          </Button>
        </div>
      ) : (
        <>
          {error ? (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          ) : null}
          {requiresConnect ? (
            <Button onPress={onEnd}>Volver a conectar</Button>
          ) : preview ? (
            <>
              <div className="bg-muted/50 rounded-xl p-4 text-sm">
                <strong>
                  {ready} {ready === 1 ? 'cliente nuevo' : 'clientes nuevos'}
                </strong>
                <span className="text-muted-foreground">
                  {' '}
                  · {preview.rows.length - ready} omitidos
                </span>
                <p className="text-muted-foreground mt-1">
                  Si hay empresa, se usará como nombre del cliente y la persona se guardará en las
                  notas. Los clientes existentes no se modifican.
                </p>
              </div>
              <ul className="max-h-96 divide-y overflow-auto rounded-xl border">
                {preview.rows.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-start justify-between gap-2 p-4">
                    <div className="min-w-0 break-words">
                      <strong>{row.clientName || row.email || row.phone || 'Sin nombre'}</strong>
                      {row.company && row.name && row.company !== row.name ? (
                        <p className="text-muted-foreground text-sm">Contacto: {row.name}</p>
                      ) : null}
                      <ContactDetails contact={row} />
                    </div>
                    <span className="text-muted-foreground text-xs">
                      {row.status === 'duplicate'
                        ? 'Omitido · duplicado'
                        : row.status === 'missing_name'
                          ? 'Omitido · sin nombre'
                          : 'Nuevo cliente'}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="bg-background sticky bottom-0 flex flex-wrap justify-between gap-2 border-t py-4">
                <Button
                  variant="outline"
                  isDisabled={busy}
                  onPress={() => {
                    setPreview(null)
                    setError(null)
                  }}
                >
                  Volver a la selección
                </Button>
                <div className="flex gap-2">
                  <Button variant="ghost" isDisabled={busy} onPress={close}>
                    Cancelar
                  </Button>
                  <Button isDisabled={!ready} isPending={busy} onPress={confirm}>
                    {ready === 1 ? 'Importar 1 cliente' : `Importar ${ready} clientes`}
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="space-y-3 rounded-xl border p-4">
                <div className="relative">
                  <MagnifyingGlass
                    className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
                    size={18}
                  />
                  <Input
                    aria-label="Buscar en Contactos de Google"
                    placeholder="Buscar por nombre, empresa, correo o teléfono"
                    className="pl-10"
                    maxLength={formLimits.searchQuery}
                    value={search}
                    onChange={(event) => {
                      setSearch(event.target.value)
                      setVisibleCount(pageSize)
                    }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div>
                    <strong>{selected.size} seleccionados</strong>
                    <span className="text-muted-foreground">
                      {' '}
                      · máximo {contactsSelectionLimit} por importación
                    </span>
                  </div>
                  <button
                    type="button"
                    className="text-primary font-medium underline-offset-4 hover:underline"
                    onClick={() => {
                      setOnlySelected(!onlySelected)
                      setVisibleCount(pageSize)
                    }}
                  >
                    {onlySelected ? 'Ver todos' : 'Ver seleccionados'}
                  </button>
                </div>
                <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 text-xs">
                  <output>
                    {loading
                      ? `Cargando contactos… ${contacts.length} disponibles`
                      : loaded
                        ? `${filtered.length} ${filtered.length === 1 ? 'contacto' : 'contactos'}${search || onlySelected ? ' encontrados' : ''}`
                        : `${contacts.length} contactos cargados`}
                  </output>
                  {visible.length ? (
                    <button
                      type="button"
                      className="text-primary font-medium underline-offset-4 hover:underline"
                      disabled={busy}
                      onClick={() => {
                        const all = selectedVisible === visible.length
                        setSelected((current) => {
                          const next = new Set(current)
                          for (const contact of visible) {
                            if (all) next.delete(contact.id)
                            else if (next.size < contactsSelectionLimit) next.add(contact.id)
                          }
                          return next
                        })
                      }}
                    >
                      {selectedVisible === visible.length
                        ? 'Quitar selección visible'
                        : 'Seleccionar visibles'}
                    </button>
                  ) : null}
                </div>
                {!loading && !loaded && !requiresConnect ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onPress={() => {
                      setError(null)
                      setRetry((value) => value + 1)
                    }}
                  >
                    Reintentar carga
                  </Button>
                ) : null}
                {visible.length ? (
                  <ul className="max-h-96 divide-y overflow-auto rounded-lg border">
                    {visible.map((contact) => (
                      <li key={contact.id}>
                        <label
                          className={`hover:bg-muted/50 flex cursor-pointer items-center gap-3 p-3 transition-colors ${selected.has(contact.id) ? 'bg-primary/5' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={selected.has(contact.id)}
                            className="accent-primary size-4 shrink-0"
                            disabled={
                              busy ||
                              (selected.size >= contactsSelectionLimit && !selected.has(contact.id))
                            }
                            onChange={(event) => toggle(contact.id, event.target.checked)}
                          />
                          <span
                            aria-hidden="true"
                            className="bg-muted text-muted-foreground flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
                          >
                            {(contact.name || contact.company || '?')
                              .trim()
                              .charAt(0)
                              .toLocaleUpperCase()}
                          </span>
                          <span className="min-w-0 flex-1 break-words">
                            <strong className="block text-sm">
                              {contact.name || contact.company || 'Sin nombre'}
                            </strong>
                            {contact.company && contact.name && contact.company !== contact.name ? (
                              <span className="text-muted-foreground block text-xs">
                                {contact.company}
                              </span>
                            ) : null}
                            <ContactDetails contact={contact} />
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                ) : !loading ? (
                  <p className="text-muted-foreground py-6 text-center text-sm">
                    {onlySelected
                      ? 'Todavía no has seleccionado contactos.'
                      : search
                        ? 'No encontramos contactos con esa búsqueda.'
                        : 'No hay contactos guardados en esta cuenta de Google.'}
                  </p>
                ) : null}
                {filtered.length > visibleCount ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onPress={() => setVisibleCount((count) => count + pageSize)}
                  >
                    Mostrar más contactos
                  </Button>
                ) : null}
                {selected.size >= contactsSelectionLimit ? (
                  <p className="text-muted-foreground text-xs">
                    Has alcanzado el máximo de {contactsSelectionLimit}. Puedes importar el resto en
                    otra selección.
                  </p>
                ) : null}
              </div>
              <div className="bg-background sticky bottom-0 flex flex-wrap justify-between gap-2 border-t py-4">
                <Button variant="outline" isDisabled={busy} onPress={close}>
                  Cancelar
                </Button>
                <Button isDisabled={!selected.size} isPending={busy} onPress={review}>
                  Revisar {selected.size ? `selección (${selected.size})` : 'selección'}
                </Button>
              </div>
              <p className="text-muted-foreground text-xs">
                Solo se importan los contactos que elijas y confirmes. No se modifica tu agenda de
                Google.
              </p>
            </>
          )}
        </>
      )}
    </section>
  )
}

function ContactDetails({ contact }: { contact: Pick<GoogleContact, 'email' | 'phone'> }) {
  return (
    <span className="text-muted-foreground flex flex-wrap gap-x-3 text-xs">
      {contact.email ? <span>{contact.email}</span> : null}
      {contact.phone ? <span>{contact.phone}</span> : null}
    </span>
  )
}
