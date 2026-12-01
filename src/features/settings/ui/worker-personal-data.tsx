import { Button } from '@doscientos/ui'
import { IdentificationCard, PencilSimple, WarningCircle } from '@phosphor-icons/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { TextField } from '@/shared/ui/form'
import { FormDialog } from '@/shared/ui/form-dialog'

import {
  saveWorkerPersonalData,
  workerPersonalDataQuery,
  type WorkerPersonalData,
} from '../application/worker-personal-data-actions'
import {
  MAX_WORKER_FIELD_LENGTH,
  MAX_WORKER_PHONE_LENGTH,
  validWorkerDocumentId,
  validWorkerPhone,
} from '../domain/worker-personal-data'

export function WorkerPersonalDataSection({
  tenantId,
  workerId,
}: {
  tenantId: string
  workerId: string
}) {
  const query = useQuery(workerPersonalDataQuery(tenantId, workerId))
  const cache = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<WorkerPersonalData>({ dni: '', phone: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    if (!validWorkerDocumentId(draft.dni) || !validWorkerPhone(draft.phone) || busy) return
    setBusy(true)
    setError('')
    try {
      await saveWorkerPersonalData(tenantId, workerId, draft)
      await cache.invalidateQueries({
        queryKey: workerPersonalDataQuery(tenantId, workerId).queryKey,
      })
      setEditing(false)
    } catch {
      setError('No se pudieron guardar los datos. Inténtalo de nuevo.')
    } finally {
      setBusy(false)
    }
  }

  const heading = (
    <h3 className="flex items-center gap-2 font-semibold">
      <IdentificationCard aria-hidden="true" size={18} />
      Datos personales
    </h3>
  )
  if (query.isPending)
    return (
      <section aria-label="Datos personales" className="space-y-3">
        {heading}
        <output className="text-muted-foreground text-sm">Cargando datos personales…</output>
      </section>
    )
  if (query.isError)
    return (
      <section aria-label="Datos personales" className="space-y-3">
        {heading}
        <p role="alert" className="text-destructive text-sm">
          No se pudieron cargar los datos personales.
        </p>
        <Button size="sm" variant="outline" onPress={() => void query.refetch()}>
          Reintentar
        </Button>
      </section>
    )
  const data = query.data
  const dni = data.dni.trim()
  const phone = data.phone.trim()
  return (
    <section aria-label="Datos personales" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {heading}
        <Button
          variant="outline"
          size="sm"
          className="min-h-9"
          onPress={() => {
            setDraft(data)
            setError('')
            setEditing(true)
          }}
        >
          <PencilSimple aria-hidden="true" />
          Editar datos personales
        </Button>
      </div>
      <dl className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0 space-y-1">
          <dt className="text-muted-foreground text-xs font-medium">Documento de identidad</dt>
          <dd className="text-sm wrap-anywhere">
            {dni || (
              <span className="inline-flex items-center gap-1.5 font-medium">
                <WarningCircle size={16} aria-hidden="true" className="shrink-0" />
                Falta el documento de identidad
              </span>
            )}
          </dd>
        </div>
        <div className="min-w-0 space-y-1">
          <dt className="text-muted-foreground text-xs font-medium">Teléfono</dt>
          <dd className="text-sm wrap-anywhere">
            {phone || <span className="text-muted-foreground">Sin indicar</span>}
          </dd>
        </div>
      </dl>
      <FormDialog
        open={editing}
        onOpenChange={setEditing}
        title="Datos personales"
        description="Completa los datos del trabajador."
        submitLabel="Guardar"
        submitDisabled={!validWorkerDocumentId(draft.dni) || !validWorkerPhone(draft.phone)}
        isSubmitting={busy}
        isDirty={draft.dni !== data.dni || draft.phone !== data.phone}
        onSubmit={() => void save()}
      >
        <TextField
          label="DNI u otro documento"
          placeholder="12345678Z o AB-1234567"
          helper="Se admite el formato del país de origen; no se comprueba con reglas españolas."
          value={draft.dni}
          onChange={(dni) => setDraft({ ...draft, dni })}
          maxLength={MAX_WORKER_FIELD_LENGTH}
          required
        />
        <TextField
          label="Teléfono (opcional)"
          type="tel"
          placeholder="600 123 456"
          value={draft.phone}
          onChange={(phone) => setDraft({ ...draft, phone })}
          maxLength={MAX_WORKER_PHONE_LENGTH}
          helper={
            draft.phone.trim() && !validWorkerPhone(draft.phone)
              ? 'Escribe de 9 a 15 dígitos; se permiten prefijo +, espacios, paréntesis y guiones, pero no letras.'
              : 'Opcional. Admite prefijo internacional y separadores habituales.'
          }
        />
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
      </FormDialog>
    </section>
  )
}
