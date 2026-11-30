import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@doscientos/ui'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { useState } from 'react'

import { useSession } from '@/features/auth'
import { contactsStatusQuery, GoogleContactsDialog, GoogleContactsError } from '@/features/clients'

export function GoogleContactsSettings({ tenantId }: { tenantId: string }) {
  const userId = useSession()?.userId
  const search = useSearch({ from: '/ajustes' })
  const navigate = useNavigate({ from: '/ajustes' })
  const status = useQuery(contactsStatusQuery(tenantId, userId))
  const [open, setOpen] = useState(false)
  const callback = search.contacts
  const disabled = status.data?.enabled === false

  return (
    <>
      <Card variant="flat" className="h-full min-w-0">
        <CardHeader className="gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="bg-muted/60 flex size-11 shrink-0 items-center justify-center rounded-lg">
              <img
                src="/integraciones/google-contacts-logo.png"
                alt=""
                width={28}
                height={28}
                className="rounded-full"
              />
            </span>
            {status.data ? (
              <output className="flex flex-wrap gap-1.5">
                <Badge variant="neutral">{disabled ? 'Conexión pendiente' : 'Solo lectura'}</Badge>
              </output>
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
            <p role="alert" className="text-destructive">
              {status.error instanceof GoogleContactsError
                ? status.error.message
                : 'No se pudo comprobar la importación.'}
            </p>
          ) : null}
          {disabled && !status.isError ? (
            <p className="text-muted-foreground text-sm">
              Todavía no puedes conectar Google. Mientras tanto, puedes importar un CSV desde
              Clientes.
            </p>
          ) : null}
        </CardContent>
        {status.isError || status.data?.enabled ? (
          <CardFooter className="mt-auto justify-end gap-2">
            {status.isError ? (
              <Button variant="outline" onPress={() => void status.refetch()}>
                Reintentar
              </Button>
            ) : (
              <Button variant="outline" onPress={() => setOpen(true)}>
                Importar desde Google
              </Button>
            )}
          </CardFooter>
        ) : null}
      </Card>
      {open || callback ? (
        <GoogleContactsDialog
          open
          tenantId={tenantId}
          returnTo="settings"
          callbackError={callback === 'error'}
          onClose={() => {
            setOpen(false)
            if (callback) void navigate({ search: { tab: 'integraciones' }, replace: true })
          }}
        />
      ) : null}
    </>
  )
}
