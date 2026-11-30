import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { useState } from 'react'

import { useSession } from '@/features/auth'
import {
  beginContacts,
  contactsStatusQuery,
  GoogleContactsError,
  GoogleContactsPicker,
} from '@/features/clients'

export function GoogleContactsSettings({ tenantId }: { tenantId: string }) {
  const userId = useSession()?.userId
  const search = useSearch({ from: '/ajustes' })
  const navigate = useNavigate({ from: '/ajustes' })
  const queryClient = useQueryClient()
  const options = contactsStatusQuery(tenantId, userId)
  const key = options.queryKey
  const status = useQuery(options)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const opened = search.contacts === 'importar' || search.contacts === 'error'
  const disabled = status.data?.enabled === false
  const canImport = status.data?.enabled === true && !status.isError

  async function start() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await beginContacts(tenantId)
    } catch (cause) {
      setError(cause instanceof GoogleContactsError ? cause.message : 'No se pudo abrir Google.')
      setBusy(false)
    }
  }

  function go(next: 'importar' | undefined) {
    void navigate({
      search: { tab: 'integraciones', ...(next ? { contacts: next } : {}) },
      replace: true,
    })
  }

  function onEnd() {
    queryClient.setQueryData(key, { enabled: true, connected: false })
    void queryClient.invalidateQueries({ queryKey: key })
    go(undefined)
  }

  return (
    <Card variant="flat" className={opened ? 'min-w-0 sm:col-span-2' : 'min-w-0'}>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <span className="bg-muted/60 flex size-11 items-center justify-center rounded-lg">
            <img
              src="/integraciones/google-contacts-logo.png"
              alt=""
              width={28}
              height={28}
              className="rounded-full"
            />
          </span>
          {status.data ? (
            <Badge variant="neutral">{disabled ? 'Conexión pendiente' : 'Solo lectura'}</Badge>
          ) : null}
        </div>
        <CardTitle>
          <h3>Contactos de Google</h3>
        </CardTitle>
        <CardDescription>
          Elige qué contactos quieres convertir en clientes de esta empresa.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {status.isPending ? <output>Comprobando disponibilidad…</output> : null}
        {status.isError ? (
          <div className="space-y-2">
            <p role="alert" className="text-destructive">
              {status.error instanceof GoogleContactsError
                ? status.error.message
                : 'No se pudo comprobar la importación.'}
            </p>
            <Button variant="outline" onPress={() => void status.refetch()}>
              Reintentar
            </Button>
          </div>
        ) : null}
        {disabled && !status.isError ? (
          <p className="text-muted-foreground text-sm">
            Todavía no puedes conectar Google. Mientras tanto, puedes importar un CSV desde
            Clientes.
          </p>
        ) : null}
        {opened && canImport && status.data?.connected ? (
          <GoogleContactsPicker
            key={`${tenantId}:${userId ?? ''}`}
            tenantId={tenantId}
            onEnd={onEnd}
          />
        ) : opened ? (
          <>
            {canImport ? (
              <>
                <p className="text-muted-foreground text-sm">
                  Solo leemos el nombre, la empresa, el email y el teléfono. Nada se copia hasta que
                  elijas los contactos y confirmes. No hay sincronización y no se cambia nada en
                  Google.
                </p>
                {error || search.contacts === 'error' ? (
                  <p role="alert" className="text-destructive">
                    {error ?? 'No se completó el acceso a Google. Puedes intentarlo de nuevo.'}
                  </p>
                ) : null}
                <Button onPress={() => void start()} isPending={busy}>
                  Continuar con Google
                </Button>
              </>
            ) : null}
            <Button variant="ghost" isDisabled={busy} onPress={() => go(undefined)}>
              Volver a Integraciones
            </Button>
          </>
        ) : canImport ? (
          <Button variant="outline" onPress={() => go('importar')}>
            Importar desde Google
          </Button>
        ) : null}
      </CardContent>
    </Card>
  )
}
