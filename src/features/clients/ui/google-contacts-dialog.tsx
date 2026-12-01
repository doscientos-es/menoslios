import {
  Button,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { useSession } from '@/features/auth'

import {
  beginContacts,
  closeContacts,
  GoogleContactsError,
} from '../application/google-contacts-api'
import { contactsStatusQuery } from '../application/google-contacts-status'
import { GoogleContactsPicker } from './google-contacts-picker'

export function GoogleContactsDialog({
  tenantId,
  open,
  onClose,
  returnTo,
  callbackError = false,
}: {
  tenantId: string
  open: boolean
  onClose: () => void
  returnTo: 'clients' | 'settings'
  callbackError?: boolean
}) {
  const userId = useSession()?.userId
  const options = contactsStatusQuery(tenantId, userId)
  const status = useQuery({ ...options, enabled: open && Boolean(tenantId && userId) })
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function finish() {
    void queryClient.invalidateQueries({ queryKey: options.queryKey })
    onClose()
  }

  function dismiss() {
    if (busy) return
    if (status.data?.connected) void closeContacts(tenantId).catch(() => undefined)
    finish()
  }

  async function connect() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await beginContacts(tenantId, returnTo)
    } catch (cause) {
      setError(cause instanceof GoogleContactsError ? cause.message : 'No se pudo abrir Google.')
      setBusy(false)
    }
  }

  return (
    <DialogRoot
      open={open}
      onOpenChange={(next) => {
        if (!next) dismiss()
      }}
    >
      <DialogContent
        className="app-dialog app-dialog--details google-contacts-dialog max-h-[90dvh] w-full overflow-y-auto"
        showCloseButton={!busy}
      >
        <DialogHeader className="pr-8">
          <DialogTitle>Importar desde Google</DialogTitle>
          <DialogDescription>
            Selecciona los contactos que quieras añadir como clientes.
          </DialogDescription>
        </DialogHeader>
        {status.isPending ? (
          <output>Comprobando disponibilidad…</output>
        ) : status.isError ? (
          <div className="space-y-3">
            <p role="alert" className="text-destructive">
              {status.error instanceof GoogleContactsError
                ? status.error.message
                : 'No se pudo comprobar la importación.'}
            </p>
            <Button variant="outline" onPress={() => void status.refetch()}>
              Reintentar
            </Button>
          </div>
        ) : !status.data?.enabled ? (
          <p className="text-muted-foreground text-sm">
            La conexión todavía no está disponible. Puedes importar clientes desde Excel o CSV.
          </p>
        ) : status.data.connected ? (
          <GoogleContactsPicker
            key={`${tenantId}:${userId ?? ''}`}
            tenantId={tenantId}
            onEnd={finish}
            onBusyChange={setBusy}
          />
        ) : (
          <div className="space-y-4">
            <div className="bg-muted/50 rounded-xl p-4 text-sm">
              <p>Conecta tu cuenta de Google para elegir contactos.</p>
              <p className="text-muted-foreground mt-2">
                Solo se leen el nombre, la empresa, el correo y el teléfono. No se copia nada hasta
                que confirmes y no se modifica tu agenda.
              </p>
            </div>
            {error || callbackError ? (
              <p role="alert" className="text-destructive">
                {error ?? 'No se completó el acceso a Google. Puedes intentarlo de nuevo.'}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button variant="outline" isDisabled={busy} onPress={dismiss}>
                Cancelar
              </Button>
              <Button isPending={busy} onPress={() => void connect()}>
                Continuar con Google
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </DialogRoot>
  )
}
