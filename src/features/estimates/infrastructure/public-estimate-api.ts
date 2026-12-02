import type { Client, Estimate, EstimateSignature, Tenant } from '@/shared/domain/types'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import {
  clientFromRow,
  estimateFromRow,
  tenantFromRow,
  type EstimateRow,
} from '@/shared/store/supabase-mappers'

const fiscalFields = ['name', 'taxId', 'address', 'postalCode', 'city'] as const
export type PublicFiscalField = (typeof fiscalFields)[number]
export type PublicFiscalData = Partial<Record<PublicFiscalField, string>>

function readFiscalRequirements(value: unknown): PublicFiscalField[] | undefined {
  return Array.isArray(value) ? fiscalFields.filter((field) => value.includes(field)) : undefined
}

export type PublicEstimate = {
  estimate: Estimate
  tenant: Tenant
  client: Client | undefined
  publicationSource: 'publication' | 'migration'
  changeRequest?: 'received'
  fiscalRequirements?: PublicFiscalField[]
}
export type PublicAction = 'view' | 'accept' | 'reject' | 'request_changes'
export type PublicResult =
  | { ok: true; data: PublicEstimate }
  | { ok: false; error: string; status?: string; fiscalRequirements?: PublicFiscalField[] }

type ErrorContext = {
  json?: () => Promise<{ error?: string; status?: string; fiscal_requirements?: unknown }>
}
type Payload = {
  estimate: EstimateRow
  tenant: Record<string, unknown>
  client: Record<string, unknown> | null
  publicationSource: 'publication' | 'migration'
  changeRequest?: 'received'
  fiscal_requirements?: unknown
}

/** Calls the public-estimate Edge Function: the link token is the only credential. */
export async function callPublicEstimate(
  token: string,
  action: PublicAction,
  options: {
    name?: string
    signature?: EstimateSignature
    message?: string
    operationId?: string
    fiscal?: PublicFiscalData
  } = {},
): Promise<PublicResult> {
  const { data, error } = await createBrowserSupabaseClient().functions.invoke<Payload>(
    'public-estimate',
    {
      body: {
        token,
        action,
        ...options,
      },
    },
  )
  if (error || !data) {
    const body = await (error as { context?: ErrorContext } | null)?.context
      ?.json?.()
      .catch(() => undefined)
    const fiscalRequirements = readFiscalRequirements(body?.fiscal_requirements)
    return {
      ok: false,
      error: body?.error ?? 'unknown',
      ...(body?.status ? { status: body.status } : {}),
      ...(fiscalRequirements ? { fiscalRequirements } : {}),
    }
  }
  const fiscalRequirements = readFiscalRequirements(data.fiscal_requirements)
  return {
    ok: true,
    data: {
      estimate: estimateFromRow(data.estimate),
      tenant: tenantFromRow(data.tenant),
      client: data.client ? clientFromRow(data.client) : undefined,
      publicationSource: data.publicationSource,
      ...(data.changeRequest ? { changeRequest: data.changeRequest } : {}),
      ...(fiscalRequirements ? { fiscalRequirements } : {}),
    },
  }
}
