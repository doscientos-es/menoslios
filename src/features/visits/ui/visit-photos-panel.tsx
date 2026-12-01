import { Button, toast } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { useActionLock } from '@/shared/lib/use-action-lock'
import { browserOnline, useBrowserOnline } from '@/shared/lib/use-browser-online'

import {
  listVisitPhotos,
  photoExtension,
  uploadVisitPhoto,
  type VisitPhotoPhase,
} from '../application/visit-photo-actions'
import {
  listPendingVisitPhotos,
  listenForPendingVisitPhotoChanges,
  removePendingVisitPhoto,
  savePendingVisitPhoto,
  visitPhotoQueueKey,
  type PendingVisitPhoto,
} from '../application/visit-photo-queue'
import { visitPhotoPhaseLabels } from '../domain/visit-photo-layout'
import { VisitPhotoGallery } from './visit-photo-gallery'

export function VisitPhotosPanel({
  tenantId,
  visitId,
  userId,
  closed,
}: {
  tenantId: string
  visitId: string
  userId: string
  closed: boolean
}) {
  const queryClient = useQueryClient()
  const online = useBrowserOnline()
  const queryKey = ['visit-photos', tenantId, visitId, userId]
  const photos = useQuery({
    queryKey,
    queryFn: () => listVisitPhotos(tenantId, visitId),
    refetchInterval: 8 * 60_000,
  })
  const [file, setFile] = useState<File | null>(null)
  const [phase, setPhase] = useState<VisitPhotoPhase>('before')
  const [caption, setCaption] = useState('')
  const [uploading, setUploading] = useState(false)
  const uploadLock = useActionLock()
  const [sendError, setSendError] = useState<string | null>(null)
  const [pending, setPending] = useState<PendingVisitPhoto[]>([])
  const [queueError, setQueueError] = useState<string | null>(null)
  const [loadedScope, setLoadedScope] = useState<string | null>(null)
  const scope = `${userId}:${tenantId}:${visitId}`
  const queueReady = loadedScope === scope
  const fileInput = useRef<HTMLInputElement>(null)
  const cameraInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let active = true
    let generation = 0
    function reload() {
      const current = ++generation
      void listPendingVisitPhotos(userId, tenantId, visitId)
        .then((items) => {
          if (active && current === generation) {
            setPending(items)
            setQueueError(null)
          }
        })
        .catch((error: unknown) => {
          if (active && current === generation)
            setQueueError(
              error instanceof Error ? error.message : 'No se pudo abrir la cola de fotos.',
            )
        })
        .finally(() => {
          if (active && current === generation) setLoadedScope(scope)
        })
    }
    const unsubscribe = listenForPendingVisitPhotoChanges(reload)
    reload()
    return () => {
      active = false
      unsubscribe()
    }
  }, [userId, tenantId, visitId, scope])

  async function send(item: PendingVisitPhoto) {
    if (uploading || closed || !browserOnline() || !uploadLock.acquire()) return
    setSendError(null)
    setUploading(true)
    try {
      await uploadVisitPhoto({
        tenantId: item.tenantId,
        visitId: item.visitId,
        photoId: item.photoId,
        operationId: item.operationId,
        phase: item.phase,
        caption: item.caption,
        file: new File([item.blob], item.name, {
          type: item.mimeType,
          lastModified: item.lastModified,
        }),
      })
      await removePendingVisitPhoto(item.key)
      setPending((items) => items.filter((photo) => photo.key !== item.key))
      await queryClient.invalidateQueries({ queryKey })
      toast.success('Fotografía guardada en el parte')
    } catch (error) {
      setSendError(item.key)
      toast.error('No se pudo guardar la fotografía', {
        description: error instanceof Error ? error.message : 'Conserva el archivo y reintenta.',
      })
    } finally {
      uploadLock.release()
      setUploading(false)
    }
  }

  async function upload() {
    if (
      !file ||
      uploading ||
      closed ||
      !queueReady ||
      queueError ||
      photos.isPending ||
      photos.isError
    )
      return
    try {
      photoExtension(file)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Imagen no válida')
      return
    }
    if ((photos.data?.length ?? 0) + pending.length >= 20) {
      toast.error('La visita ya tiene 20 fotografías')
      return
    }
    const photoId = crypto.randomUUID()
    const item: PendingVisitPhoto = {
      key: visitPhotoQueueKey(userId, tenantId, visitId, photoId),
      userId,
      tenantId,
      visitId,
      photoId,
      operationId: crypto.randomUUID(),
      phase,
      caption: caption.trim(),
      name: file.name,
      mimeType: file.type,
      lastModified: file.lastModified,
      blob: file,
    }
    if (!uploadLock.acquire()) return
    setUploading(true)
    try {
      await savePendingVisitPhoto(item)
      setPending((items) => [...items, item])
      setFile(null)
      setCaption('')
      if (fileInput.current) fileInput.current.value = ''
      if (cameraInput.current) cameraInput.current.value = ''
      toast.success('Fotografía guardada en este dispositivo')
    } catch (error) {
      toast.error('No se pudo conservar la fotografía', {
        description: error instanceof Error ? error.message : 'Conserva el archivo original.',
      })
    } finally {
      uploadLock.release()
      setUploading(false)
    }
  }

  async function discard(item: PendingVisitPhoto) {
    if (uploading || !uploadLock.acquire()) return
    setUploading(true)
    try {
      await removePendingVisitPhoto(item.key)
      setPending((items) => items.filter((photo) => photo.key !== item.key))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo descartar la fotografía.')
    } finally {
      uploadLock.release()
      setUploading(false)
    }
  }

  return (
    <section
      className="border-border space-y-3 border-t pt-4"
      aria-label="Fotografías de la visita"
    >
      <h3 className="font-medium">Fotografías antes y después</h3>
      {queueError ? (
        <p role="alert" className="text-destructive text-sm">
          {queueError}
        </p>
      ) : null}
      {pending.length ? (
        <div className="space-y-2">
          <p className="text-warning text-sm">
            {pending.length === 1 ? '1 foto pendiente' : `${pending.length} fotos pendientes`} en
            este dispositivo.{' '}
            {online
              ? 'Envíalas o descártalas antes de completar la visita.'
              : 'No se han enviado; vuelve a conectarte para enviarlas.'}
          </p>
          <ul className="space-y-2">
            {pending.map((item) => (
              <li
                key={item.key}
                className="border-border flex flex-wrap items-center gap-2 rounded-lg border p-2 text-sm"
              >
                <span className="min-w-0 flex-1 truncate">
                  {visitPhotoPhaseLabels[item.phase]} · {item.name}
                </span>
                {!closed ? (
                  <Button
                    size="sm"
                    className="min-h-11"
                    aria-label={`Enviar ${item.name}`}
                    isDisabled={uploading || !online}
                    onPress={() => void send(item)}
                  >
                    Enviar
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="outline"
                  className="min-h-11"
                  aria-label={`Descartar ${item.name}`}
                  isDisabled={uploading}
                  onPress={() => void discard(item)}
                >
                  Descartar
                </Button>
                {sendError === item.key ? (
                  <p role="alert" className="text-destructive w-full text-xs">
                    No se pudo confirmar el envío. La foto sigue en este dispositivo; puedes
                    reintentar.
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {!online ? (
        <p className="text-muted-foreground text-sm">
          {photos.data?.length
            ? 'Sin conexión. Mostrando las últimas fotos cargadas en esta pestaña.'
            : 'Sin conexión. No se pueden comprobar las fotos enviadas.'}
        </p>
      ) : null}
      {photos.isPending && online ? (
        <p className="text-muted-foreground text-sm">Cargando fotografías…</p>
      ) : null}
      {photos.isError && online ? (
        <div className="border-border flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm">
          <p role="alert" className="text-destructive">
            No se pudieron cargar las fotografías. Reintenta antes de añadir otra.
          </p>
          <Button
            variant="outline"
            size="sm"
            className="min-h-11"
            onPress={() => void photos.refetch()}
          >
            Reintentar fotografías
          </Button>
        </div>
      ) : null}
      {photos.data?.length ? (
        <VisitPhotoGallery
          photos={photos.data}
          tenantId={tenantId}
          visitId={visitId}
          userId={userId}
          closed={closed}
        />
      ) : photos.isSuccess && online ? (
        <p className="text-muted-foreground text-sm">Todavía no hay fotografías enviadas.</p>
      ) : null}
      {!closed ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="min-w-0 text-sm">
            Hacer foto
            <input
              ref={cameraInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              disabled={uploading}
              className="border-input bg-background mt-1 block min-h-11 w-full min-w-0 rounded-lg border p-2"
              onChange={(event) => {
                const selected = event.target.files?.[0]
                if (!selected) return
                if (fileInput.current) fileInput.current.value = ''
                setFile(selected)
              }}
            />
          </label>
          <label className="min-w-0 text-sm">
            Elegir una imagen
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={uploading}
              className="border-input bg-background mt-1 block min-h-11 w-full min-w-0 rounded-lg border p-2"
              onChange={(event) => {
                const selected = event.target.files?.[0]
                if (!selected) return
                if (cameraInput.current) cameraInput.current.value = ''
                setFile(selected)
              }}
            />
          </label>
          {file ? (
            <output className="text-muted-foreground text-xs wrap-break-word sm:col-span-2">
              Imagen seleccionada: {file.name}
            </output>
          ) : null}
          <label className="text-sm">
            Momento
            <select
              value={phase}
              disabled={uploading}
              className="border-input bg-background mt-1 block min-h-11 w-full min-w-0 rounded-lg border p-2"
              onChange={(event) => setPhase(event.target.value as VisitPhotoPhase)}
            >
              {Object.entries(visitPhotoPhaseLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm sm:col-span-2">
            Descripción de la imagen
            <input
              value={caption}
              maxLength={300}
              disabled={uploading}
              className="border-input bg-background mt-1 block min-h-11 w-full min-w-0 rounded-lg border p-2"
              onChange={(event) => setCaption(event.target.value)}
            />
          </label>
          <div className="sm:col-span-2">
            <Button
              size="sm"
              className="min-h-11"
              isDisabled={
                !file ||
                uploading ||
                !queueReady ||
                Boolean(queueError) ||
                photos.isPending ||
                photos.isError
              }
              onPress={() => void upload()}
            >
              {uploading ? 'Guardando fotografía…' : 'Preparar fotografía'}
            </Button>
            <p className="text-muted-foreground mt-1 text-xs">
              JPEG, PNG o WebP · hasta 10 MB · máximo 20 fotografías por visita. Preparar no envía
              la foto.
            </p>
          </div>
        </div>
      ) : null}
    </section>
  )
}
