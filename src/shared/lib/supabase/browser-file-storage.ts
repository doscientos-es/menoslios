import type { FileStorage, UploadInput } from '@doscientos/files-core'
import { createSupabaseFileStorage } from '@doscientos/files-supabase'

import { createBrowserSupabaseClient } from './client'

export function browserFileStorage(bucket: string) {
  return createSupabaseFileStorage(createBrowserSupabaseClient(), { bucket })
}

/** Preserve Supabase Storage's prior default; the adapter forwards unset fields. */
export function uploadStorageFile(
  storage: Pick<FileStorage, 'upload'>,
  input: Omit<UploadInput, 'upsert' | 'cacheControl'>,
) {
  return storage.upload({ ...input, cacheControl: '3600', upsert: false })
}

export async function downloadStorageBlob(storage: Pick<FileStorage, 'download'>, path: string) {
  const { body } = await storage.download(path)
  if (!(body instanceof Blob)) throw new Error('No se pudo descargar el archivo.')
  return body
}

export async function signedStorageUrl(
  storage: Pick<FileStorage, 'getDownloadUrl'>,
  path: string,
  expiresIn: number,
) {
  const { url } = await storage.getDownloadUrl(path, { expiresIn })
  if (!url) throw new Error('No se pudo obtener el enlace al archivo.')
  return url
}
