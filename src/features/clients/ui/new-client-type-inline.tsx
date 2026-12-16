import { Button } from '@doscientos/ui'
import { Plus } from '@phosphor-icons/react'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'

import { addClientType, clientTypesQuery, type ClientType } from '../application/client-types'

const MAX_TYPE_LABEL = 80

/**
 * Creates a client type without leaving the client form and selects it. A name that
 * already exists (ignoring case) selects that type instead of failing.
 */
export function NewClientTypeInline({
  tenantId,
  types,
  onCreated,
}: {
  tenantId: string
  types: readonly ClientType[]
  onCreated: (value: string) => void
}) {
  const id = useId()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  // Move the focus to the name only after the person asks to create a type.
  useEffect(() => {
    if (open) input.current?.focus()
  }, [open])

  function close() {
    setOpen(false)
    setName('')
    setError('')
  }

  async function create() {
    const label = name.trim()
    if (busy) return
    if (!label || label.length > MAX_TYPE_LABEL) {
      setError(`Escribe un nombre de 1 a ${MAX_TYPE_LABEL} caracteres.`)
      return
    }
    const existing = types.find((type) => type.label.trim().toLowerCase() === label.toLowerCase())
    if (existing) {
      onCreated(existing.value)
      close()
      return
    }
    setBusy(true)
    setError('')
    try {
      const position = Math.max(0, ...types.map((type) => type.position)) + 1
      const value = await addClientType(tenantId, label, position)
      await queryClient.invalidateQueries({
        queryKey: clientTypesQuery(tenantId).queryKey,
      })
      onCreated(value)
      close()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo crear el tipo.')
    } finally {
      setBusy(false)
    }
  }

  if (!open)
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="w-fit max-md:min-h-11"
        onPress={() => setOpen(true)}
      >
        <Plus aria-hidden="true" />
        Nuevo tipo de cliente
      </Button>
    )

  return (
    <div className="border-border grid gap-2 rounded-md border p-3">
      <label htmlFor={`${id}-name`} className="text-sm font-medium">
        Nombre del nuevo tipo
      </label>
      <input
        id={`${id}-name`}
        ref={input}
        maxLength={MAX_TYPE_LABEL}
        placeholder="Ej. Constructora"
        className="border-input bg-background w-full min-w-0 rounded-md border px-3 py-2 text-base"
        value={name}
        disabled={busy}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          // Inside the client form: Enter creates the type instead of saving the client.
          if (event.key === 'Enter') {
            event.preventDefault()
            void create()
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            close()
          }
        }}
      />
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          className="max-md:min-h-11"
          isDisabled={busy || !name.trim()}
          onPress={() => void create()}
        >
          {busy ? 'Creando…' : 'Crear y seleccionar'}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="max-md:min-h-11"
          isDisabled={busy}
          onPress={close}
        >
          Cancelar
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        También puedes renombrar, ordenar o eliminar tipos en Personalización.
      </p>
    </div>
  )
}
