import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

export const estimateFiscalFields = ['name', 'taxId', 'address', 'postalCode', 'city'] as const
export type EstimateFiscalField = (typeof estimateFiscalFields)[number]
export type EstimateFiscalData = Partial<Record<EstimateFiscalField, string>>

export class EstimateFiscalDataRequired extends Error {
  constructor() {
    super('Completa los datos fiscales del cliente antes de aprobar.')
    this.name = 'EstimateFiscalDataRequired'
  }
}

export type ManualEstimateAcceptance = {
  accepted_at: string
  accepted_by: string
  evidence_description: string
}

export async function loadManualEstimateAcceptance(
  tenantId: string,
  estimateId: string,
): Promise<ManualEstimateAcceptance | null> {
  const { data, error } = await createBrowserSupabaseClient()
    .from('estimate_manual_acceptances')
    .select('accepted_at,accepted_by,evidence_description')
    .eq('tenant_id', tenantId)
    .eq('estimate_id', estimateId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data as ManualEstimateAcceptance | null
}

export async function loadEstimateAcceptanceFiscalRequirements(
  tenantId: string,
  estimateId: string,
): Promise<EstimateFiscalField[]> {
  const { data, error } = await createBrowserSupabaseClient().rpc(
    'estimate_acceptance_fiscal_requirements',
    { p_tenant_id: tenantId, p_estimate_id: estimateId },
  )
  if (error) throw new Error(error.message)
  const fields: ReadonlySet<unknown> = new Set(estimateFiscalFields)
  if (!Array.isArray(data) || data.some((field: unknown) => !fields.has(field))) {
    throw new Error('No se pudieron comprobar los datos fiscales del cliente.')
  }
  return estimateFiscalFields.filter((field) => data.includes(field))
}

export async function acceptEstimateManually(
  tenantId: string,
  estimateId: string,
  operationId: string,
  acceptedBy: string,
  evidenceDescription: string,
  fiscal?: EstimateFiscalData,
): Promise<string> {
  const { data, error } = await createBrowserSupabaseClient().rpc(
    'accept_estimate_manually_with_fiscal',
    {
      p_tenant_id: tenantId,
      p_estimate_id: estimateId,
      p_operation_id: operationId,
      p_accepted_by: acceptedBy.trim(),
      p_evidence_description: evidenceDescription.trim(),
      p_fiscal: fiscal ?? {},
    },
  )
  if (error?.code === 'P0422') throw new EstimateFiscalDataRequired()
  if (error || typeof data !== 'string')
    throw new Error(error?.message ?? 'No se pudo registrar la aceptación manual.')
  return data
}
