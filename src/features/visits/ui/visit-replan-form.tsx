import { Button, toast } from '@doscientos/ui'
import { useEffect, useRef, useState } from 'react'

import { SelectField, TextField } from '@/shared/ui/form'

import {
  replanServiceVisit,
  type TechnicianOption,
  type VisitSummary,
} from '../application/visit-actions'
import { VisitOccurrenceScope } from './visit-occurrence-scope'
import { VisitSubstitutionPanel } from './visit-substitution-panel'

function localDateTime(instant: string, timezone: string) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(new Date(instant))
    .replace(' ', 'T')
}

export function VisitReplanForm({
  tenantId,
  visit,
  technicians,
  onDone,
  onCancel,
  onPendingChange,
  showAvailabilitySuggestions = false,
  focusOnOpen = false,
}: {
  tenantId: string
  visit: VisitSummary
  technicians: TechnicianOption[]
  onDone: () => Promise<void>
  onCancel: () => void
  onPendingChange?: (pending: boolean) => void
  showAvailabilitySuggestions?: boolean
  focusOnOpen?: boolean
}) {
  const [localStart, setLocalStart] = useState(() =>
    localDateTime(visit.scheduled_start_at, visit.timezone),
  )
  const [duration, setDuration] = useState(() =>
    String(
      Math.round(
        (Date.parse(visit.scheduled_end_at) - Date.parse(visit.scheduled_start_at)) / 60_000,
      ),
    ),
  )
  const [assignedUserId, setAssignedUserId] = useState(visit.assigned_user_id ?? '')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const operationIds = useRef(new Map<string, string>())
  const inFlight = useRef(false)
  const headingRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (focusOnOpen) headingRef.current?.focus()
  }, [focusOnOpen])
  const durationMinutes = Number(duration)
  const proposedDate = new Date(`${localStart}:00Z`)
  const validSchedule =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(localStart) &&
    Number.isFinite(proposedDate.valueOf()) &&
    proposedDate.toISOString().slice(0, 16) === localStart &&
    Number.isInteger(durationMinutes) &&
    durationMinutes >= 15 &&
    durationMinutes <= 720
  const valid = validSchedule && reason.trim().length > 0 && reason.trim().length <= 500

  async function save() {
    if (inFlight.current || !valid) return
    const payload = {
      tenantId,
      visitId: visit.id,
      expectedUpdatedAt: visit.updated_at,
      localStart,
      durationMinutes,
      assignedUserId: assignedUserId || null,
      reason: reason.trim(),
    }
    const key = JSON.stringify(payload)
    let operationId = operationIds.current.get(key)
    if (!operationId) {
      operationId = crypto.randomUUID()
      operationIds.current.set(key, operationId)
    }
    inFlight.current = true
    setBusy(true)
    onPendingChange?.(true)
    try {
      await replanServiceVisit({ ...payload, operationId })
      operationIds.current.delete(key)
      await onDone()
      toast.success('Visita reprogramada')
    } catch (error) {
      toast.error('No se pudo reprogramar la visita', {
        description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
      })
    } finally {
      inFlight.current = false
      onPendingChange?.(false)
      setBusy(false)
    }
  }

  return (
    <div className="bg-muted/40 mt-3 w-full space-y-3 rounded-lg border p-4">
      <p ref={headingRef} tabIndex={focusOnOpen ? -1 : undefined} className="font-medium">
        Reprogramar «{visit.title}»
      </p>
      <VisitOccurrenceScope
        visit={visit}
        action="move"
        next={validSchedule ? { localStart, durationMinutes } : undefined}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="Nuevo inicio local"
          type="datetime-local"
          value={localStart}
          onChange={setLocalStart}
          placeholder="Fecha y hora"
          helper={`Zona horaria: ${visit.timezone}`}
        />
        <TextField
          label="Duración en minutos"
          type="number"
          value={duration}
          onChange={setDuration}
          placeholder="60"
          min={15}
          max={720}
        />
        <SelectField
          label="Técnico"
          value={assignedUserId}
          options={[
            {
              value: '',
              label: visit.work_team_id ? 'Mantener equipo asignado' : 'Pendiente de asignar',
            },
            ...technicians.map((person) => ({ value: person.id, label: person.label })),
          ]}
          onChange={setAssignedUserId}
        />
        {visit.work_team_id ? (
          <p className="text-muted-foreground text-sm">
            Si seleccionas un técnico, sustituirá al equipo asignado.
          </p>
        ) : null}
        <TextField
          label="Motivo del cambio"
          value={reason}
          onChange={setReason}
          maxLength={500}
          placeholder="Ejemplo: petición del cliente"
        />
      </div>
      {showAvailabilitySuggestions ? (
        <VisitSubstitutionPanel
          tenantId={tenantId}
          visit={visit}
          technicians={technicians}
          localStart={localStart}
          durationMinutes={durationMinutes}
          selectedId={assignedUserId}
          saving={busy}
          onChoose={setAssignedUserId}
        />
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button isDisabled={busy || !valid} onPress={() => void save()}>
          {busy
            ? 'Guardando…'
            : visit.contract_occurrence_on
              ? 'Mover solo esta visita'
              : 'Guardar cambio'}
        </Button>
        <Button variant="ghost" isDisabled={busy} onPress={onCancel}>
          Cancelar
        </Button>
      </div>
    </div>
  )
}
