import { FileStorageError, type FileStorage, type UploadInput } from '@doscientos/files-core'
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
  return withStorageFeedback('No se pudo subir el archivo. Vuelve a intentarlo.', () =>
    storage.upload({ ...input, cacheControl: '3600', upsert: false }),
  )
}

export async function downloadStorageBlob(storage: Pick<FileStorage, 'download'>, path: string) {
  const { body } = await withStorageFeedback('No se pudo descargar el archivo.', () =>
    storage.download(path),
  )
  if (!(body instanceof Blob)) throw new Error('No se pudo descargar el archivo.')
  return body
}

export async function signedStorageUrl(
  storage: Pick<FileStorage, 'getDownloadUrl'>,
  path: string,
  expiresIn: number,
) {
  const { url } = await withStorageFeedback('No se pudo obtener el enlace al archivo.', () =>
    storage.getDownloadUrl(path, { expiresIn }),
  )
  if (!url) throw new Error('No se pudo obtener el enlace al archivo.')
  return url
}

// Keep the provider cause available to the immutable retry flow without showing it in the UI.
async function withStorageFeedback<T>(message: string, operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    if (!(error instanceof FileStorageError)) throw error
    throw new FileStorageError(
      error.code,
      error.operation,
      message,
      { cause: error.cause },
      error.details,
    )
  }
}
