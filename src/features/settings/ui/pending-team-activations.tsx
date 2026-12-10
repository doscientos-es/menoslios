import { Button, ConfirmDialog } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'

import {
  pendingTeamActivationsQuery,
  revokePendingInvitation,
  teamQuery,
  type TeamMember,
} from '../application/team-actions'

export function PendingTeamActivations({
  tenantId,
  members,
}: {
  tenantId: string
  members: TeamMember[]
}) {
  const pending = useQuery(pendingTeamActivationsQuery(tenantId))
  const queryClient = useQueryClient()
  const [selected, setSelected] = useState<TeamMember | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const people = members.filter((member) => pending.data?.includes(member.userId))

  async function revoke() {
    if (!selected || busy) return
    setBusy(true)
    try {
      const result = await revokePendingInvitation(tenantId, selected.userId)
      if (!result.ok) {
        setMessage(result.message)
        return
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: pendingTeamActivationsQuery(tenantId).queryKey }),
        queryClient.invalidateQueries({ queryKey: teamQuery(tenantId).queryKey }),
      ])
      setMessage('Invitación revocada. Su enlace ya no sirve.')
      setSelected(null)
    } catch {
      setMessage('No se pudo confirmar la revocación. Comprueba la lista antes de reintentar.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      aria-labelledby="pending-activations-heading"
      className="border-border space-y-2 rounded-lg border p-4"
    >
      <h3 id="pending-activations-heading" className="text-sm font-semibold">
        Invitaciones pendientes
      </h3>
      <p className="text-muted-foreground text-xs">
        Personas invitadas que aún no han activado su cuenta.
      </p>
      {pending.isPending ? (
        <p className="text-muted-foreground text-sm">Cargando invitaciones…</p>
      ) : null}
      {pending.isError ? (
        <p role="alert" className="text-destructive text-sm">
          No se pudieron cargar las invitaciones pendientes.
        </p>
      ) : null}
      {pending.isSuccess && people.length === 0 ? (
        <p className="text-muted-foreground text-sm">No hay cuentas pendientes de activar.</p>
      ) : null}
      {pending.isSuccess && people.length > 0 ? (
        <ul className="space-y-2">
          {people.map((person) => (
            <li key={person.userId} className="flex flex-wrap items-center justify-between gap-2">
              <Link
                to="/trabajadores"
                search={{ persona: person.userId }}
                className="text-primary text-sm hover:underline"
              >
                {person.fullName ? `${person.fullName} · ${person.email}` : person.email}
              </Link>
              <Button
                variant="outline"
                size="sm"
                className="min-h-11"
                isDisabled={busy}
                onPress={() => {
                  setMessage(null)
                  setSelected(person)
                }}
              >
                Revocar invitación
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {message ? (
        <p role="status" aria-live="polite" className="text-muted-foreground text-sm">
          {message}
        </p>
      ) : null}
      <ConfirmDialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setSelected(null)
        }}
        title="¿Revocar esta invitación?"
        description={
          selected
            ? `Se eliminará la cuenta aún sin activar de ${selected.fullName || selected.email}; su enlace dejará de funcionar. Si la persona ya activó la cuenta, no cambiaremos su acceso.`
            : ''
        }
        confirmLabel={busy ? 'Revocando…' : 'Revocar invitación'}
        destructive
        isPending={busy}
        onConfirm={() => void revoke()}
      />
    </section>
  )
}
