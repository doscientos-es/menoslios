import { logoUpload, uploadExtension } from '@/shared/domain/upload-file'
import {
  browserFileStorage,
  signedStorageUrl,
  uploadStorageFile,
} from '@/shared/lib/supabase/browser-file-storage'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

const bucket = 'worker-avatars'

export async function loadWorkerAvatar(tenantId: string, userId: string) {
  const client = createBrowserSupabaseClient()
  const { data, error } = await client
    .from('worker_avatars')
    .select('object_path')
    .eq('tenant_id', tenantId)
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw new Error('No se pudo cargar la foto.')
  if (!data) return null
  try {
    return await signedStorageUrl(browserFileStorage(bucket), data.object_path, 1800)
  } catch {
    throw new Error('No se pudo cargar la foto.')
  }
}

export async function saveWorkerAvatar(tenantId: string, userId: string, file: File | null) {
  const client = createBrowserSupabaseClient()
  const storage = browserFileStorage(bucket)
  let path: string | null = null
  if (file) {
    const extension = uploadExtension(file, logoUpload)
    path = `${tenantId}/${userId}/${crypto.randomUUID()}.${extension}`
    try {
      await uploadStorageFile(storage, { path, body: file, contentType: file.type })
    } catch {
      throw new Error('No se pudo subir la foto. Inténtalo de nuevo.')
    }
  }
  let previousPath: unknown
  try {
    const result = await client.rpc('set_worker_avatar', {
      p_tenant: tenantId,
      p_user: userId,
      p_path: path,
    })
    if (result.error) throw result.error
    previousPath = result.data
  } catch {
    // The delete policy protects the current reference if the RPC actually committed.
    if (path) await storage.remove(path).catch(() => undefined)
    throw new Error('No se pudo guardar la foto. Comprueba tus permisos e inténtalo de nuevo.')
  }
  if (typeof previousPath === 'string' && previousPath !== path)
    await storage.remove(previousPath).catch(() => undefined)
}
