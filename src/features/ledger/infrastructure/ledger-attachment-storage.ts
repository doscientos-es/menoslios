import type { LedgerEntry } from '@/shared/domain/types'
import { receiptUpload, uploadExtension } from '@/shared/domain/upload-file'
import {
  browserFileStorage,
  downloadStorageBlob,
  uploadStorageFile,
} from '@/shared/lib/supabase/browser-file-storage'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

import { uploadLedgerFileInChunks } from './ledger-tus-upload'
import {
  clearLedgerUploadCheckpoint,
  ledgerUploadExpiration,
  makeLedgerUploadFingerprint,
  readLedgerUploadCheckpoint,
  resumableLedgerChunkSize,
  saveLedgerUploadCheckpoint,
} from './ledger-upload-checkpoint'

export { clearLedgerUploadCheckpoint, readLedgerUploadCheckpoint, resumableLedgerChunkSize }

type AttachmentOwner = Pick<LedgerEntry, 'tenantId' | 'id'>
export type PendingLedgerAttachment = { id: string; file: File }
export type LedgerAttachment = { key: string; name: string }

const storage = () => createBrowserSupabaseClient().storage.from('ledger-attachments')
const folder = ({ tenantId, id }: AttachmentOwner) => `${tenantId}/${id}`

export function ledgerAttachmentKey({ id, file }: PendingLedgerAttachment) {
  const extension = uploadExtension(file, receiptUpload)
  const base = file.name
    .replace(/\.[^.]*$/, '')
    .normalize('NFKD')
    .replace(/\p{Mark}/gu, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120)
  return `${id}_${base || 'justificante'}.${extension}`
}

export async function listLedgerAttachments(entry: AttachmentOwner) {
  const files: LedgerAttachment[] = []
  const limit = 100
  for (let offset = 0; ; offset += limit) {
    const { data, error } = await storage().list(folder(entry), {
      limit,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    })
    if (error) throw new Error('No se pudieron cargar los justificantes.')
    for (const row of data) {
      if (row.id) files.push({ key: row.name, name: row.name.slice(37) })
    }
    if (data.length < limit) return files
  }
}

export async function uploadLedgerAttachment(
  entry: AttachmentOwner,
  pending: PendingLedgerAttachment,
  options?: {
    userId: string
    signal?: AbortSignal
    onProgress?: (bytesSent: number, total: number) => void
    onCheckpoint?: (persisted: boolean) => void
  },
) {
  const key = ledgerAttachmentKey(pending)
  const scope = options ? { ...entry, userId: options.userId } : null
  const previous = scope ? readLedgerUploadCheckpoint(scope) : null
  if (previous && pending.file.size <= resumableLedgerChunkSize) {
    throw new Error('Selecciona el mismo archivo o descarta la subida anterior.')
  }
  if (options && scope && pending.file.size > resumableLedgerChunkSize) {
    const fingerprint = await makeLedgerUploadFingerprint(pending.file)
    options.signal?.throwIfAborted()
    if (previous && previous.fingerprint !== fingerprint) {
      throw new Error('Selecciona el mismo archivo o descarta la subida anterior.')
    }
    const checkpoint = previous ?? {
      attachmentId: pending.id,
      fingerprint,
      expiresAt: ledgerUploadExpiration(),
      uploadUrl: null,
    }
    const path = `${folder(entry)}/${ledgerAttachmentKey({ ...pending, id: checkpoint.attachmentId })}`
    const save = () => {
      const persisted = saveLedgerUploadCheckpoint(scope, checkpoint)
      options.onCheckpoint?.(persisted)
    }
    const alreadyUploaded = async () => {
      const { data, error } = await storage().exists(path)
      options.signal?.throwIfAborted()
      return data === true && !error
    }
    save()
    try {
      // Recover a lost final response without uploading the same bytes again.
      if (!previous?.uploadUrl || !(await alreadyUploaded())) {
        await uploadLedgerFileInChunks({
          ...options,
          path,
          file: pending.file,
          uploadUrl: checkpoint.uploadUrl,
          onUrl: (uploadUrl) => {
            checkpoint.uploadUrl = uploadUrl
            save()
          },
        })
      }
    } catch {
      options.signal?.throwIfAborted()
      // The final response may have been lost. Only this operation's immutable key can count.
      if (!checkpoint.uploadUrl || !(await alreadyUploaded())) {
        throw new Error('No se confirmó la subida. Reintenta con el mismo archivo.')
      }
    }
    clearLedgerUploadCheckpoint(scope)
    options.onCheckpoint?.(false)
    return
  }
  const path = `${folder(entry)}/${key}`
  try {
    await uploadStorageFile(browserFileStorage('ledger-attachments'), {
      path,
      body: pending.file,
      contentType: pending.file.type,
    })
  } catch {
    // Keep the existing provider-specific check for an ambiguous upload outcome.
    const { data } = await storage().exists(path)
    if (!data) throw new Error('No se pudo subir el justificante. Vuelve a intentarlo.')
  }
}

export async function downloadLedgerAttachment(entry: AttachmentOwner, file: LedgerAttachment) {
  const blob = await downloadStorageBlob(
    browserFileStorage('ledger-attachments'),
    `${folder(entry)}/${file.key}`,
  ).catch(() => {
    throw new Error('No se pudo descargar el justificante.')
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function removeLedgerAttachment(entry: AttachmentOwner, file: LedgerAttachment) {
  const { data, error } = await storage().remove([`${folder(entry)}/${file.key}`])
  if (error || data.length !== 1) throw new Error('No se pudo eliminar el justificante.')
}
