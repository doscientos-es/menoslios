import { browserFileStorage, downloadStorageBlob } from '@/shared/lib/supabase/browser-file-storage'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { uploadImmutableFile } from '@/shared/lib/supabase/immutable-file'

import { validateWorkerDocumentFile } from '../domain/worker-document-file'

const bucket = 'worker-documents'

export type WorkerDocument = {
  id: string
  name: string
  object_path: string
  created_at: string
}

export async function listWorkerDocuments(tenantId: string, workerId: string) {
  const { data, error } = await createBrowserSupabaseClient()
    .from('worker_documents')
    .select('id,name,object_path,created_at')
    .eq('tenant_id', tenantId)
    .eq('worker_id', workerId)
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return (data ?? []) as WorkerDocument[]
}

export async function uploadWorkerDocument(input: {
  tenantId: string
  workerId: string
  id: string
  file: File
}) {
  const { tenantId, workerId, id, file } = input
  const validationError = validateWorkerDocumentFile(file)
  if (validationError) throw new Error(validationError)
  const name = file.name.trim().slice(0, 240)
  const db = createBrowserSupabaseClient()
  const path = `${tenantId}/${workerId}/${id}`
  await uploadImmutableFile(browserFileStorage(bucket), {
    path,
    body: file,
    contentType: file.type,
  })
  const { error } = await db.rpc('register_worker_document', {
    p_tenant_id: tenantId,
    p_worker_id: workerId,
    p_id: id,
    p_name: name,
  })
  if (error) throw new Error(error.message)
}

export async function downloadWorkerDocument(path: string) {
  return downloadStorageBlob(browserFileStorage(bucket), path)
}
