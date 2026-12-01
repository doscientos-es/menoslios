import { listVisitPhotos, photoExtension } from './visit-photo-actions'
import {
  listPendingVisitPhotos,
  savePendingVisitPhotoBatch,
  visitPhotoQueueKey,
} from './visit-photo-queue'

export async function stageVisitReportPhotos(
  userId: string,
  tenantId: string,
  visitId: string,
  files: readonly File[],
  signal: AbortSignal,
) {
  if (!files.length) return
  const [uploaded, pending] = await Promise.all([
    listVisitPhotos(tenantId, visitId),
    listPendingVisitPhotos(userId, tenantId, visitId),
  ])
  signal.throwIfAborted()
  if (uploaded.length + pending.length + files.length > 20)
    throw new Error('No caben todas las fotos: la visita admite hasta 20.')
  const photos = files.map((file) => {
    photoExtension(file)
    const photoId = crypto.randomUUID()
    return {
      key: visitPhotoQueueKey(userId, tenantId, visitId, photoId),
      tenantId,
      userId,
      visitId,
      photoId,
      operationId: crypto.randomUUID(),
      phase: 'other' as const,
      caption: '',
      name: file.name,
      mimeType: file.type,
      lastModified: file.lastModified,
      blob: file,
    }
  })
  await savePendingVisitPhotoBatch(photos)
}
