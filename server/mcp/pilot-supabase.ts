import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

import { clientWriteOperations } from './client-write'
import { estimateWriteOperations } from './estimate-write'
import { onlyFieldReport, pilotFieldReportAccess } from './field-consent'
import type { MenosLiosMcpOperations } from './menoslios-mcp'
import { officeReadOperations } from './office-read-supabase'
import { remainingTokenSeconds, type PilotConfig, type PilotGrant } from './pilot-config'

const jwtClaims = z.object({ exp: z.number().int().positive() })
const uuid = z.string().uuid()

function extractVerifiedExpiry(token: string) {
  try {
    const [, data] = token.split('.')
    if (!data) return null
    const decoded = JSON.parse(atob(data.replaceAll('-', '+').replaceAll('_', '/'))) as unknown
    const result = jwtClaims.safeParse(decoded)
    return result.success ? result.data.exp : null
  } catch {
    return null
  }
}

export function userDatabase(config: PilotConfig, accessToken: string) {
  return createClient(config.supabaseUrl, config.publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  })
}

/** Match Lía's current entitlement, with the MCP restricted to owners and admins. */
export async function pilotCompanyAccess(
  database: SupabaseClient,
  companyId: string,
  userId: string,
) {
  const { data: membership, error } = await database
    .from('memberships')
    .select('role')
    .eq('tenant_id', companyId)
    .eq('user_id', userId)
    .maybeSingle()
  if (error || (membership?.role !== 'owner' && membership?.role !== 'admin')) return false
  const { data, error: accessError } = await database.rpc('ai_my_access', {
    p_tenant: companyId,
  })
  return !accessError && data === true
}

export async function createPilotGrant(
  config: PilotConfig,
  companyId: string,
  upstreamAccessToken: string,
  scopes: PilotGrant['scopes'],
): Promise<PilotGrant | null> {
  const database = userDatabase(config, upstreamAccessToken)
  const { data, error } = await database.auth.getUser(upstreamAccessToken)
  if (error || !data.user || !uuid.safeParse(data.user.id).success) return null
  // The token is only decoded after Auth has verified it. This claim limits lifetime, not access.
  const upstreamExpiresAt = extractVerifiedExpiry(upstreamAccessToken)
  if (upstreamExpiresAt === null || remainingTokenSeconds(upstreamExpiresAt) < 60) return null
  const isOffice = await pilotCompanyAccess(database, companyId, data.user.id)
  const allowedScopes = isOffice ? scopes : onlyFieldReport(scopes)
  if (!allowedScopes.length || (!isOffice && !(await pilotFieldReportAccess(database, companyId))))
    return null
  return {
    companyId,
    userId: data.user.id,
    upstreamAccessToken,
    upstreamExpiresAt,
    scopes: allowedScopes,
  }
}

export function pilotReadOperations(database: SupabaseClient): MenosLiosMcpOperations {
  const requireCompanyAccess = async (grant: { companyId: string; userId: string }) => {
    if (!(await pilotCompanyAccess(database, grant.companyId, grant.userId))) {
      throw new Error('Pilot company access denied')
    }
  }

  return {
    officeReads: officeReadOperations(database, requireCompanyAccess),
    clientWrites: clientWriteOperations(database, requireCompanyAccess),
    estimateWrites: estimateWriteOperations(database, requireCompanyAccess),
    async searchClients(grant, query, page) {
      await requireCompanyAccess(grant)
      // Escape Postgres LIKE metacharacters, including PostgREST's alias (*).
      const literal = query.replace(/[\\%_*]/g, '\\$&')
      const { data, error } = await database
        .from('clients')
        .select('id,name')
        .eq('tenant_id', grant.companyId)
        .ilike('name', `%${literal}%`)
        .order('name')
        .order('id')
        .range(page * 50, page * 50 + 50)
      if (error) throw new Error('Could not read clients')
      return data ?? []
    },
    async listAgenda(grant, day) {
      await requireCompanyAccess(grant)
      const { data, error } = await database
        .rpc('list_office_visits', {
          p_tenant_id: grant.companyId,
          p_from: day,
          p_to: day,
          p_assigned_user_id: null,
          p_page: 0,
        })
        .select('title,scheduled_start_at,scheduled_end_at')
        .limit(20)
      if (error) throw new Error('Could not read visit schedule')
      const rows = z
        .array(
          z.object({
            title: z.string(),
            scheduled_start_at: z.string(),
            scheduled_end_at: z.string(),
          }),
        )
        .parse(data ?? [])
      return rows.map(({ title, scheduled_start_at, scheduled_end_at }) => ({
        title,
        startsAt: scheduled_start_at,
        endsAt: scheduled_end_at,
      }))
    },
  }
}
