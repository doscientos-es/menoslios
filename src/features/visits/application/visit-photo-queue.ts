import type { VisitPhotoPhase } from '../infrastructure/visit-photo-repository'

const databaseName = 'abaco-visit-evidence'
const storeName = 'pending-photos'
const visitPhotosChanged = 'menoslios:visit-photo-queue-changed'

function changed() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(visitPhotosChanged))
}

export type PendingVisitPhoto = {
  key: string
  userId: string
  tenantId: string
  visitId: string
  photoId: string
  operationId: string
  phase: VisitPhotoPhase
  caption: string
  name: string
  mimeType: string
  lastModified: number
  blob: Blob
}

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('Este navegador no permite guardar fotografías pendientes.'))
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(storeName)) {
        request.result.createObjectStore(storeName, { keyPath: 'key' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('No se pudo abrir la cola de fotos.'))
    request.onblocked = () =>
      reject(new Error('Cierra otras pestañas de Menos Líos e inténtalo de nuevo.'))
  })
}

async function withStore<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, mode)
    let request: IDBRequest<T>
    try {
      request = action(transaction.objectStore(storeName))
    } catch (error) {
      transaction.abort()
      database.close()
      reject(error)
      return
    }
    let result: T
    request.onsuccess = () => {
      result = request.result
    }
    transaction.oncomplete = () => {
      database.close()
      resolve(result)
    }
    transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? new Error('No se pudo guardar la cola de fotos.'))
    }
    transaction.onabort = () => {
      database.close()
      reject(transaction.error ?? new Error('Se interrumpió el guardado de la foto.'))
    }
  })
}

export function visitPhotoQueueKey(
  userId: string,
  tenantId: string,
  visitId: string,
  photoId: string,
) {
  return `${userId}:${tenantId}:${visitId}:${photoId}`
}

export async function listPendingVisitPhotos(userId: string, tenantId: string, visitId: string) {
  if (typeof indexedDB === 'undefined' || typeof IDBKeyRange === 'undefined') {
    throw new Error('Este navegador no permite guardar fotografías pendientes.')
  }
  const prefix = `${userId}:${tenantId}:${visitId}:`
  const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`)
  const items = await withStore<PendingVisitPhoto[]>('readonly', (store) => store.getAll(range))
  return items.filter(
    (item) => item.userId === userId && item.tenantId === tenantId && item.visitId === visitId,
  )
}

export async function savePendingVisitPhoto(photo: PendingVisitPhoto) {
  await withStore<IDBValidKey>('readwrite', (store) => store.put(photo))
  changed()
}

export async function removePendingVisitPhoto(key: string) {
  await withStore<undefined>('readwrite', (store) => store.delete(key))
  changed()
}

export async function clearPendingVisitPhotos() {
  if (typeof indexedDB === 'undefined') return
  await withStore<undefined>('readwrite', (store) => store.clear())
  changed()
}

export async function countPendingVisitPhotos(userId: string, tenantId: string) {
  if (typeof indexedDB === 'undefined' || typeof IDBKeyRange === 'undefined') {
    throw new Error('Este navegador no permite consultar las fotografías pendientes.')
  }
  const prefix = `${userId}:${tenantId}:`
  const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`)
  // Fetch only keys, not the locally stored photographs.
  const keys = await withStore<IDBValidKey[]>('readonly', (store) => store.getAllKeys(range))
  const counts = new Map<string, number>()
  for (const key of keys) {
    if (typeof key !== 'string' || !key.startsWith(prefix)) continue
    const [visitId, photoId, extra] = key.slice(prefix.length).split(':')
    if (!visitId || !photoId || extra !== undefined) continue
    counts.set(visitId, (counts.get(visitId) ?? 0) + 1)
  }
  return counts
}

export function listenForPendingVisitPhotoChanges(callback: () => void) {
  window.addEventListener(visitPhotosChanged, callback)
  return () => window.removeEventListener(visitPhotosChanged, callback)
}

/** A single local transaction. Nothing is uploaded or queued for automatic delivery. */
export async function savePendingVisitPhotoBatch(photos: readonly PendingVisitPhoto[]) {
  const [first, ...rest] = photos
  if (!first) return
  await withStore<IDBValidKey>('readwrite', (store) => {
    return rest.reduce((_, photo) => store.add(photo), store.add(first))
  })
  changed()
}
