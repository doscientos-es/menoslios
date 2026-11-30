import { Button, Input } from '@doscientos/ui'
import { useEffect, useRef, useState } from 'react'

import { formLimits } from '@/shared/domain/form-limits'
import { getSaveStatus, refreshStore } from '@/shared/store/store'

import {
  browseContacts,
  closeContacts,
  GoogleContactsError,
  importContacts,
  previewContacts,
  searchContacts,
} from '../application/google-contacts-api'
import { contactsSelectionLimit, type GoogleContact } from '../domain/google-contacts'

type BrowsePosition = { search: string; tokens: string[] }
const errorDescription = (error: unknown) =>
  error instanceof GoogleContactsError
    ? error.message
    : 'No se pudo completar la operación. Inténtalo de nuevo.'

export function GoogleContactsPicker({ tenantId, onEnd }: { tenantId: string; onEnd: () => void }) {
  const [position, setPosition] = useState<BrowsePosition>({ search: '', tokens: [] })
  const [search, setSearch] = useState('')
  const [list, setList] = useState<Awaited<ReturnType<typeof browseContacts>> | null>(null)
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set())
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof previewContacts>> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [requiresConnect, setRequiresConnect] = useState(false)
  const [created, setCreated] = useState<number | null>(null)
  const [searchPage, setSearchPage] = useState(0)
  const lock = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)

  function reportError(cause: unknown) {
    setError(errorDescription(cause))
    if (cause instanceof GoogleContactsError && cause.code === 'session_expired')
      setRequiresConnect(true)
  }

  useEffect(() => {
    const abort = new AbortController()
    const request = position.search
      ? searchContacts(tenantId, position.search, abort.signal)
      : browseContacts(tenantId, position.tokens.at(-1), abort.signal)
    void request
      .then((next) => {
        if (!abort.signal.aborted) setList(next)
      })
      .catch((cause: unknown) => {
        if (!abort.signal.aborted) reportError(cause)
      })
    return () => abort.abort()
  }, [tenantId, position])

  function changePage(next: BrowsePosition) {
    setError(null)
    setList(null)
    setSearchPage(0)
    setPosition(next)
  }

  function toggle(id: string, checked: boolean) {
    if (!list || lock.current) return
    setPreview(null)
    setSelected((current) => {
      const next = new Set(current)
      if (!checked) next.delete(id)
      if (checked && next.size < contactsSelectionLimit) next.add(id)
      return next
    })
  }

  async function run(operation: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError(null)
    try {
      await operation()
    } catch (cause) {
      reportError(cause)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  function review() {
    return run(async () => {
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
        setList(null)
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
  const searchPageSize = 10
  const visible = position.search
    ? list?.contacts.slice(searchPage * searchPageSize, (searchPage + 1) * searchPageSize)
    : list?.contacts

  return (
    <section aria-labelledby="google-contacts-heading" className="space-y-4">
      <h3
        id="google-contacts-heading"
        ref={heading}
        tabIndex={-1}
        className="text-lg font-semibold"
      >
        {created !== null
          ? 'Importación completada'
          : preview
            ? 'Vista previa de clientes'
            : 'Elige los contactos que quieres importar'}
      </h3>
      {created !== null ? (
        <>
          <output className="block">
            {created === 1 ? 'Se ha creado 1 cliente.' : `Se han creado ${created} clientes.`}
          </output>
          <Button onPress={onEnd}>Terminar</Button>
        </>
      ) : (
        <>
          {error ? (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          ) : null}
          {requiresConnect ? (
            <Button onPress={onEnd}>Volver a conectar</Button>
          ) : preview ? (
            <>
              <p className="text-muted-foreground text-sm">
                Si el contacto tiene empresa, se usará como nombre del cliente. El nombre de la
                persona irá en las notas de la ficha. No se modificará ningún cliente existente.
              </p>
              <ul className="divide-y rounded-lg border">
                {preview.rows.map((row) => (
                  <li key={row.id} className="space-y-1 p-3 break-words">
                    <strong>{row.clientName || row.email || row.phone || 'Sin nombre'}</strong>
                    {row.company && row.name && row.company !== row.name ? (
                      <p>Contacto: {row.name}</p>
                    ) : null}
                    <ContactDetails contact={row} />
                    <p className="text-muted-foreground text-sm">
                      {row.status === 'duplicate'
                        ? 'Omitido · email o teléfono duplicado'
                        : row.status === 'missing_name'
                          ? 'Omitido · sin nombre ni empresa'
                          : 'Nuevo cliente'}
                    </p>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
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
                <Button variant="ghost" isDisabled={busy} onPress={close}>
                  Cancelar importación
                </Button>
                <Button isDisabled={!ready} isPending={busy} onPress={confirm}>
                  {ready === 1 ? 'Importar 1 cliente' : `Importar ${ready} clientes`}
                </Button>
              </div>
            </>
          ) : (
            <>
              <form
                className="flex flex-col gap-2 sm:flex-row"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (!lock.current) changePage({ search: search.trim(), tokens: [] })
                }}
              >
                <Input
                  aria-label="Buscar en Contactos de Google"
                  placeholder="Nombre, empresa, correo o teléfono"
                  maxLength={formLimits.searchQuery}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
                <Button type="submit" variant="outline" isDisabled={busy}>
                  Buscar
                </Button>
                {position.search ? (
                  <Button
                    variant="ghost"
                    isDisabled={busy}
                    onPress={() => {
                      setSearch('')
                      changePage({ search: '', tokens: [] })
                    }}
                  >
                    Limpiar
                  </Button>
                ) : null}
              </form>
              <output className="text-muted-foreground block text-sm">
                {selected.size} de hasta {contactsSelectionLimit} seleccionados
              </output>
              {!list && !error ? <output>Cargando contactos…</output> : null}
              {!list && error ? (
                <Button variant="outline" onPress={() => changePage({ ...position })}>
                  Reintentar consulta
                </Button>
              ) : null}
              {list && !visible?.length ? (
                <p className="text-muted-foreground text-sm">
                  {position.search
                    ? 'No encontramos contactos con esa búsqueda.'
                    : 'No hay contactos en esta página.'}
                </p>
              ) : null}
              {visible?.length ? (
                <ul className="divide-y rounded-lg border">
                  {visible.map((contact) => (
                    <li key={contact.id}>
                      <label className="flex min-w-0 cursor-pointer items-start gap-3 p-3">
                        <input
                          type="checkbox"
                          checked={selected.has(contact.id)}
                          className="mt-1 size-4 shrink-0"
                          disabled={
                            busy ||
                            (selected.size >= contactsSelectionLimit && !selected.has(contact.id))
                          }
                          onChange={(event) => toggle(contact.id, event.target.checked)}
                        />
                        <span className="min-w-0 space-y-1 break-words">
                          <strong className="block">
                            {contact.name || contact.company || 'Sin nombre'}
                          </strong>
                          {contact.company && contact.name && contact.company !== contact.name ? (
                            <span className="block">{contact.company}</span>
                          ) : null}
                          <ContactDetails contact={contact} />
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                {position.search && list ? (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      isDisabled={!searchPage || busy}
                      onPress={() => setSearchPage((page) => page - 1)}
                    >
                      Anterior
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      isDisabled={(searchPage + 1) * searchPageSize >= list.contacts.length || busy}
                      onPress={() => setSearchPage((page) => page + 1)}
                    >
                      Siguiente
                    </Button>
                    <p className="text-muted-foreground text-sm">
                      Google busca por el inicio de las palabras y muestra hasta 30 coincidencias.
                    </p>
                  </>
                ) : (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      isDisabled={!list || !position.tokens.length || busy}
                      onPress={() =>
                        changePage({ search: '', tokens: position.tokens.slice(0, -1) })
                      }
                    >
                      Anterior
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      isDisabled={!list?.nextPage || busy}
                      onPress={() => {
                        if (list?.nextPage)
                          changePage({ search: '', tokens: [...position.tokens, list.nextPage] })
                      }}
                    >
                      Siguiente
                    </Button>
                  </>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" isDisabled={busy} onPress={close}>
                  Cancelar importación
                </Button>
                <Button isDisabled={!selected.size} isPending={busy} onPress={() => void review()}>
                  Revisar selección
                </Button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  )
}

function ContactDetails({ contact }: { contact: Pick<GoogleContact, 'email' | 'phone'> }) {
  return (
    <span className="text-muted-foreground flex flex-wrap gap-x-3 text-sm">
      {contact.email ? <span>{contact.email}</span> : null}
      {contact.phone ? <span>{contact.phone}</span> : null}
    </span>
  )
}
