import { FileStorageError, type FileStorage, type UploadInput } from '@doscientos/files-core'

import { uploadStorageFile } from './browser-file-storage'

/** Retry a stable operation path without replacing a previously uploaded object. */
export async function uploadImmutableFile(
  storage: Pick<FileStorage, 'upload'>,
  input: Omit<UploadInput, 'upsert' | 'cacheControl'>,
) {
  try {
    await uploadStorageFile(storage, input)
  } catch (error) {
    if (!isExistingStorageObject(error)) throw error
  }
}

function isExistingStorageObject(error: unknown): boolean {
  const cause: unknown =
    error instanceof FileStorageError && error.code === 'provider_error' ? error.cause : error
  if (typeof cause !== 'object' || cause === null) return false
  const status = 'status' in cause ? cause.status : undefined
  const code = 'statusCode' in cause ? cause.statusCode : undefined
  if (
    status === 409 &&
    (code === 'KeyAlreadyExists' || code === 'ResourceAlreadyExists' || code === 'Duplicate')
  ) {
    return true
  }
  // Older Storage responses include a numeric conflict code in the body.
  return (
    (status === undefined || status === 400 || status === 409) && (code === '409' || code === 409)
  )
}
