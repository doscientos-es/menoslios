import type { Invoice, Tenant } from '@/shared/domain/types'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { invoiceFromRow, tenantFromRow } from '@/shared/store/supabase-mappers'

export type PublicInvoice = { invoice: Invoice; tenant: Tenant }
export type PublicInvoiceResult = { ok: true; data: PublicInvoice } | { ok: false; error: string }

type Payload = {
  invoice: Record<string, unknown>
  tenant: Record<string, unknown>
}
type ErrorContext = { json?: () => Promise<{ error?: string }> }

export async function loadPublicInvoice(token: string): Promise<PublicInvoiceResult> {
  const { data, error } = await createBrowserSupabaseClient().functions.invoke<Payload>(
    'public-invoice',
    { body: { token } },
  )
  if (error || !data) {
    const body = await (error as { context?: ErrorContext } | null)?.context
      ?.json?.()
      .catch(() => undefined)
    return { ok: false, error: body?.error ?? 'not_found' }
  }
  return {
    ok: true,
    data: { invoice: invoiceFromRow(data.invoice), tenant: tenantFromRow(data.tenant) },
  }
}
