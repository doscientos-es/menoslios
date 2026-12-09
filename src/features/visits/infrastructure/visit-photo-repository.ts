import { validateFile } from '@doscientos/files-core'

import { browserFileStorage, signedStorageUrl } from '@/shared/lib/supabase/browser-file-storage'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { uploadImmutableFile } from '@/shared/lib/supabase/immutable-file'

const bucket = 'visit-photos'
const mimeExtensions: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

export type VisitPhotoPhase = 'before' | 'after' | 'other'
export type VisitPhoto = {
  id: string
  phase: VisitPhotoPhase
  caption: string
  storage_path: string
  created_at: string
  url: string
}
export type VisitPhotoReference = Pick<VisitPhoto, 'id' | 'phase' | 'caption'>

export function photoExtension(file: File) {
  const extension = mimeExtensions[file.type]
  const valid = validateFile(file, {
    maxSize: 10 * 1024 * 1024,
    allowedTypes: Object.keys(mimeExtensions),
    requireType: true,
    requireSize: true,
    allowEmpty: false,
  }).valid
  if (!extension || !valid) {
    throw new Error('Elige una imagen JPEG, PNG o WebP de hasta 10 MB.')
  }
  return extension
}

export async function listVisitPhotos(tenantId: string, visitId: string): Promise<VisitPhoto[]> {
  const db = createBrowserSupabaseClient()
  const { data, error } = await db
    .from('service_visit_photos')
    .select('id,phase,caption,storage_path,created_at')
    .eq('tenant_id', tenantId)
    .eq('visit_id', visitId)
    .order('created_at')
  if (error) throw new Error(error.message)
  const storage = browserFileStorage(bucket)
  return Promise.all(
    (data ?? []).map(async (photo) => {
      const url = await signedStorageUrl(storage, photo.storage_path, 600)
      return { ...photo, url } as VisitPhoto
    }),
  )
}

export async function listVisitPhotoReferences(
  tenantId: string,
  visitId: string,
): Promise<VisitPhotoReference[]> {
  const { data, error } = await createBrowserSupabaseClient()
    .from('service_visit_photos')
    .select('id,phase,caption')
    .eq('tenant_id', tenantId)
    .eq('visit_id', visitId)
    .order('created_at')
  if (error) throw new Error(error.message)
  return (data ?? []) as VisitPhotoReference[]
}

export async function uploadVisitPhoto(input: {
  tenantId: string
  visitId: string
  photoId: string
  operationId: string
  phase: VisitPhotoPhase
  caption: string
  file: File
}) {
  const extension = photoExtension(input.file)
  const db = createBrowserSupabaseClient()
  const path = `${input.tenantId}/${input.visitId}/${input.photoId}.${extension}`
  await uploadImmutableFile(browserFileStorage(bucket), {
    path,
    body: input.file,
    contentType: input.file.type,
  })
  const { data, error } = await db.rpc('register_service_visit_photo', {
    p_tenant_id: input.tenantId,
    p_visit_id: input.visitId,
    p_photo_id: input.photoId,
    p_phase: input.phase,
    p_caption: input.caption,
    p_extension: extension,
    p_operation_id: input.operationId,
  })
  if (error) throw new Error(error.message)
  return data as string
}
