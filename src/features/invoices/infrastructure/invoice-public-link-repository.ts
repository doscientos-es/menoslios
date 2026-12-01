import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

import type { InvoicePublicLinkAttempt } from '../domain/invoice-public-link'

export type OfficeInvoicePublicLink = {
  id: string
  expires_at: string
  created_at: string
  revoked_at: string | null
}

export async function createInvoicePublicLink(
  tenantId: string,
  invoiceId: string,
  attempt: InvoicePublicLinkAttempt,
) {
  const { data, error } = await createBrowserSupabaseClient().rpc('create_invoice_public_link', {
    p_tenant_id: tenantId,
    p_invoice_id: invoiceId,
    p_token: attempt.token,
    p_expires_at: attempt.expiresAt,
    p_operation_id: attempt.operationId,
  })
  if (error || typeof data !== 'string')
    throw new Error(error?.message ?? 'No se pudo confirmar el enlace.')
  return data
}

export async function listInvoicePublicLinks(tenantId: string, invoiceId: string) {
  const { data, error } = await createBrowserSupabaseClient()
    .from('invoice_public_links')
    .select('id,expires_at,created_at,revoked_at')
    .eq('tenant_id', tenantId)
    .eq('invoice_id', invoiceId)
    .order('created_at', { ascending: false })
    .limit(10)
  if (error) throw new Error('No se pudieron consultar los enlaces de la factura.')
  return (data ?? []) as OfficeInvoicePublicLink[]
}

export async function revokeInvoicePublicLink(
  tenantId: string,
  linkId: string,
  operationId: string,
) {
  const { data, error } = await createBrowserSupabaseClient().rpc('revoke_invoice_public_link', {
    p_tenant_id: tenantId,
    p_link_id: linkId,
    p_operation_id: operationId,
  })
  if (error || data !== true) throw new Error(error?.message ?? 'No se confirmó la revocación.')
}
