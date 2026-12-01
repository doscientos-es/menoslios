import { Button } from '@doscientos/ui'
import { Camera } from '@phosphor-icons/react'
import { useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState, type ReactNode } from 'react'

import {
  saveWorkerAvatar,
  useSession,
  useWorkerAvatar,
  UserAvatar,
  workerAvatarKey,
} from '@/features/auth'

export function WorkerPhotoSettings({
  userId,
  name,
  identity,
}: {
  userId: string
  name: string
  identity?: ReactNode
}) {
  const session = useSession()
  const photo = useWorkerAvatar(userId)
  const queryClient = useQueryClient()
  const helpId = useId()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function change(file: File | null) {
    const tenantId = session?.tenantId
    if (!tenantId || busy) return
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await saveWorkerAvatar(tenantId, userId, file)
      setMessage(file ? 'Foto actualizada.' : 'Foto eliminada.')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'No se pudo guardar la foto.')
    } finally {
      await queryClient.invalidateQueries({ queryKey: workerAvatarKey(tenantId, userId) })
      setBusy(false)
    }
  }

  return (
    <section className="space-y-3" aria-label={`Foto de ${name}`}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
          <UserAvatar
            name={name}
            userId={userId}
            avatarUrl={userId === session?.userId ? session.avatarUrl : null}
            className={identity ? 'size-14 shrink-0' : 'size-11 shrink-0'}
          />
          <div className="min-w-0">
            {identity ?? <p className="text-sm font-medium">Foto de trabajador (opcional)</p>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="min-h-9"
            aria-describedby={helpId}
            isDisabled={busy}
            onPress={() => input.current?.click()}
          >
            <Camera aria-hidden="true" />
            {photo.data ? 'Cambiar foto' : 'Añadir foto'}
          </Button>
          {photo.data ? (
            <Button
              variant="ghost"
              size="sm"
              className="min-h-9"
              isDisabled={busy}
              onPress={() => void change(null)}
            >
              Quitar foto
            </Button>
          ) : null}
        </div>
      </div>
      <p id={helpId} className="text-muted-foreground text-xs">
        Foto visible solo en esta empresa · JPG, PNG o WebP · Máximo 2 MB
      </p>
      <input
        ref={input}
        type="file"
        hidden
        accept="image/jpeg,image/png,image/webp"
        disabled={busy}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void change(file)
        }}
      />
      {busy || message ? (
        <output className="text-muted-foreground block text-sm">
          {busy ? 'Guardando foto…' : message}
        </output>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      {photo.isError ? (
        <p role="alert" className="text-destructive text-sm">
          No se pudo cargar la foto.
        </p>
      ) : null}
    </section>
  )
}
