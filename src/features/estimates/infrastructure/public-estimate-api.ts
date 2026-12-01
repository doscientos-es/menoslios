import type { Client, Estimate, EstimateSignature, Tenant } from '@/shared/domain/types'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import {
  clientFromRow,
  estimateFromRow,
  tenantFromRow,
  type EstimateRow,
} from '@/shared/store/supabase-mappers'

export type PublicEstimate = {
  estimate: Estimate
  tenant: Tenant
  client: Client | undefined
  publicationSource: 'publication' | 'migration'
  changeRequest?: 'received'
}
export type PublicAction = 'view' | 'accept' | 'reject' | 'request_changes'
export type PublicResult =
  | { ok: true; data: PublicEstimate }
  | { ok: false; error: string; status?: string }

type ErrorContext = { json?: () => Promise<{ error?: string; status?: string }> }
type Payload = {
  estimate: EstimateRow
  tenant: Record<string, unknown>
  client: Record<string, unknown> | null
  publicationSource: 'publication' | 'migration'
  changeRequest?: 'received'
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
    return {
      ok: false,
      error: body?.error ?? 'unknown',
      ...(body?.status ? { status: body.status } : {}),
    }
  }
  return {
    ok: true,
    data: {
      estimate: estimateFromRow(data.estimate),
      tenant: tenantFromRow(data.tenant),
      client: data.client ? clientFromRow(data.client) : undefined,
      publicationSource: data.publicationSource,
      ...(data.changeRequest ? { changeRequest: data.changeRequest } : {}),
    },
  }
}
