import type { SupabaseClient } from '@supabase/supabase-js'

export const fieldReportScope = 'visits:report_draft'

/** Fail closed. The RPC identifies the caller from the verified Supabase session. */
export async function pilotFieldReportAccess(database: SupabaseClient, companyId: string) {
  const { data, error } = await database.rpc('mcp_my_field_report_access', {
    p_tenant: companyId,
  })
  return !error && data === true
}

export function onlyFieldReport<T extends string>(scopes: readonly T[]): T[] {
  return scopes.filter(
    (scope) => scope === fieldReportScope || scope === 'visits:day' || scope === 'visits:write',
  )
}
