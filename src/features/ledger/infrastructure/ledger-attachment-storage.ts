import type { LedgerEntry } from '@/shared/domain/types'
import { receiptUpload, uploadExtension } from '@/shared/domain/upload-file'
import {
  browserFileStorage,
  downloadStorageBlob,
  uploadStorageFile,
} from '@/shared/lib/supabase/browser-file-storage'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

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
) {
  const key = ledgerAttachmentKey(pending)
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
