import type { FileStorage, UploadInput } from '@doscientos/files-core'

/** Retry a stable operation path without replacing a previously uploaded object. */
export async function uploadImmutableFile(
  storage: Pick<FileStorage, 'upload'>,
  input: Omit<UploadInput, 'upsert'>,
) {
  try {
    await storage.upload({ ...input, upsert: false })
  } catch (error) {
    const conflict =
      typeof error === 'object' &&
      error !== null &&
      'statusCode' in error &&
      String(error.statusCode) === '409'
    if (!conflict) throw error
  }
}
