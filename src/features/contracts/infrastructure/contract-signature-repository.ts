import { browserFileStorage, signedStorageUrl } from '@/shared/lib/supabase/browser-file-storage'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { uploadImmutableFile } from '@/shared/lib/supabase/immutable-file'

import { signedContractBucket, validateSignedContractPdf } from '../domain/contract-signature'
import type {
  ContractAssignmentSetup,
  ContractTaskAssignment,
} from '../domain/contract-task-assignment'

export async function loadContractAssignmentSetup(
  tenantId: string,
  contractId: string,
): Promise<ContractAssignmentSetup> {
  const { data, error } = await createBrowserSupabaseClient().rpc(
    'load_contract_assignment_setup',
    {
      p_tenant_id: tenantId,
      p_contract_id: contractId,
    },
  )
  if (error || !data)
    throw new Error(error?.message ?? 'No se pudieron cargar las tareas del contrato.')
  return data as ContractAssignmentSetup
}

export async function recordContractSignature(input: {
  tenantId: string
  contractId: string
  expectedUpdatedAt: string
  operationId: string
  file: File | null
  assignments?: ContractTaskAssignment[]
}): Promise<void> {
  const db = createBrowserSupabaseClient()
  let path: string | null = null
  if (input.file) {
    await validateSignedContractPdf(input.file)
    path = `${input.tenantId}/${input.contractId}/${input.operationId}.pdf`
    await uploadImmutableFile(browserFileStorage(signedContractBucket), {
      path,
      body: input.file,
      contentType: 'application/pdf',
    })
  }
  const { error } = await db.rpc('record_contract_signature', {
    p_tenant_id: input.tenantId,
    p_contract_id: input.contractId,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_operation_id: input.operationId,
    p_document_path: path,
    p_document_name: input.file?.name.slice(0, 240) ?? null,
    ...(input.assignments ? { p_assignments: input.assignments } : {}),
  })
  if (error) throw new Error(error.message)
}

export async function signedContractDocumentUrl(path: string): Promise<string> {
  return signedStorageUrl(browserFileStorage(signedContractBucket), path, 60)
}
