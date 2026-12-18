import { Button, ConfirmDialog } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import type { LedgerEntry } from '@/shared/domain/types'
import { receiptUpload } from '@/shared/domain/upload-file'
import { useActionLock } from '@/shared/lib/use-action-lock'
import { useBrowserOnline } from '@/shared/lib/use-browser-online'
import { newId, synchronizeStoreSaves } from '@/shared/store/store'
import { FormDrawer } from '@/shared/ui/form-drawer'
import { UploadFileField } from '@/shared/ui/upload-file-field'

import {
  clearLedgerUploadCheckpoint,
  downloadLedgerAttachment,
  listLedgerAttachments,
  readLedgerUploadCheckpoint,
  resumableLedgerChunkSize,
  removeLedgerAttachment,
  uploadLedgerAttachment,
  type LedgerAttachment,
  type PendingLedgerAttachment,
} from '../application/ledger-attachment-actions'

export function LedgerAttachmentsDialog({
  entry,
  userId,
  initialFile,
  returnToEntry = false,
  onClose,
}: {
  entry: LedgerEntry
  userId: string
  initialFile: PendingLedgerAttachment | null
  returnToEntry?: boolean
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const queryKey = ['ledger-attachments', entry.tenantId, entry.id]
  const files = useQuery({ queryKey, queryFn: () => listLedgerAttachments(entry), retry: false })
  const scope = { userId, tenantId: entry.tenantId, id: entry.id }
  const [pending, setPending] = useState(initialFile)
  const [hasCheckpoint, setHasCheckpoint] = useState(() => !!readLedgerUploadCheckpoint(scope))
  const [progress, setProgress] = useState<number | null>(null)
  const controller = useRef<AbortController | null>(null)
  const online = useBrowserOnline()
  useEffect(() => () => controller.current?.abort(), [])
  const [toRemove, setToRemove] = useState<LedgerAttachment | null>(null)
  const [busy, setBusy] = useState(false)
  const actionLock = useActionLock()
  const [error, setError] = useState(
    initialFile ? 'No se pudo completar la subida. Puedes reintentar sin añadir otro apunte.' : '',
  )

  async function run(action: () => Promise<void>) {
    if (!actionLock.acquire()) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo completar la acción.')
    } finally {
      actionLock.release()
      setBusy(false)
    }
  }

  return (
    <>
      <FormDrawer
        cancelLabel={returnToEntry ? 'Volver al detalle' : 'Cerrar'}
        open
        onOpenChange={(open) => {
          if (!open) onClose()
        }}
        title="Justificantes"
        description={`«${entry.concept}» · Solo los administradores de la empresa tienen acceso.`}
        submitLabel={
          progress !== null
            ? `Subiendo… ${progress} %`
            : busy
              ? 'Procesando…'
              : hasCheckpoint
                ? 'Reanudar subida'
                : 'Subir factura'
        }
        submitDisabled={!pending || !online}
        submitHelp={!online ? 'Sin conexión. Podrás continuar cuando vuelva.' : undefined}
        isSubmitting={busy}
        isDirty={!!pending && !hasCheckpoint}
        onSubmit={() => {
          if (!pending) return
          void run(async () => {
            const upload = new AbortController()
            controller.current = upload
            setProgress(pending.file.size > resumableLedgerChunkSize ? 0 : null)
            try {
              await synchronizeStoreSaves()
              await uploadLedgerAttachment(entry, pending, {
                userId,
                signal: upload.signal,
                onProgress: (sent, total) =>
                  setProgress(Math.min(99, Math.floor((100 * sent) / total))),
                onCheckpoint: setHasCheckpoint,
              })
              setPending(null)
              await queryClient.invalidateQueries({ queryKey })
            } finally {
              controller.current = null
              setProgress(null)
            }
          })
        }}
      >
        <div className="space-y-4 sm:col-span-2">
          {files.isPending ? <output>Cargando facturas…</output> : null}
          {files.isError ? (
            <div className="flex flex-wrap items-center gap-2">
              <p role="alert">No se pudieron cargar las facturas.</p>
              <Button size="sm" variant="outline" onPress={() => void files.refetch()}>
                Volver a cargar
              </Button>
            </div>
          ) : null}
          {files.data?.length === 0 ? (
            <p className="text-muted-foreground text-sm">Aún no hay facturas.</p>
          ) : null}
          {files.data?.length ? (
            <ul className="divide-border divide-y">
              {files.data.map((file) => (
                <li key={file.key} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="min-w-0 flex-1 text-sm break-words">{file.name}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Descargar ${file.name}`}
                    isDisabled={busy}
                    onPress={() => void run(() => downloadLedgerAttachment(entry, file))}
                  >
                    Descargar
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive"
                    aria-label={`Eliminar ${file.name}`}
                    isDisabled={busy}
                    onPress={() => setToRemove(file)}
                  >
                    Eliminar
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          {hasCheckpoint ? (
            <div className="space-y-2">
              <p className="text-muted-foreground text-sm">
                Hay una subida pendiente. Si recargas esta pestaña, vuelve a elegir el mismo archivo
                para continuar. Puedes reanudarla durante 24 horas desde que empezó.
              </p>
              <Button
                size="sm"
                variant="outline"
                isDisabled={busy}
                onPress={() => {
                  clearLedgerUploadCheckpoint(scope)
                  setHasCheckpoint(false)
                  setPending(null)
                  setError('')
                }}
              >
                Descartar subida
              </Button>
            </div>
          ) : null}
          {progress !== null ? (
            <progress
              className="w-full"
              aria-label="Progreso de subida de la factura"
              max={100}
              value={progress}
            />
          ) : null}
          <UploadFileField
            label="Foto, factura o ticket"
            rules={receiptUpload}
            file={pending?.file ?? null}
            disabled={busy}
            onChange={(file) => {
              setPending(file ? { id: newId(), file } : null)
              setError('')
            }}
          />
          {error ? (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          ) : null}
        </div>
      </FormDrawer>
      <ConfirmDialog
        open={!!toRemove}
        onOpenChange={(open) => {
          if (!open) setToRemove(null)
        }}
        title="¿Eliminar factura?"
        description={toRemove ? `«${toRemove.name}» se eliminará definitivamente.` : null}
        confirmLabel="Eliminar"
        destructive
        isPending={busy}
        onConfirm={() => {
          if (!toRemove) return
          const file = toRemove
          setToRemove(null)
          void run(async () => {
            await removeLedgerAttachment(entry, file)
            await queryClient.invalidateQueries({ queryKey })
          })
        }}
      />
    </>
  )
}
