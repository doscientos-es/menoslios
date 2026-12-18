import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

import { queryWorkBillingQueue } from '../../src/features/invoices/infrastructure/work-billing-queue-query'
import { clientWriteOperations } from './client-write'
import { estimateWriteOperations } from './estimate-write'
import { onlyFieldReport, pilotFieldReportAccess } from './field-consent'
import type { MenosLiosMcpOperations } from './menoslios-mcp'
import { officeReadOperations } from './office-read-supabase'
import { appOrigin, remainingTokenSeconds, type PilotConfig, type PilotGrant } from './pilot-config'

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
    async billingQueue(grant, page, workId) {
      await requireCompanyAccess(grant)
      const result = await queryWorkBillingQueue(database, grant.companyId, page, workId)
      return {
        summary: result.summary,
        nextPage: result.hasNext ? page + 1 : null,
        work: result.items.map(({ id, title, clientName, completedAt, items, evidence }) => ({
          id,
          title,
          clientName,
          completedAt,
          missingReports: evidence.missingReports,
          pendingBillingDecisions: evidence.pendingBillingDecisions,
          items: items.slice(0, 10).map(({ label, action }) => ({
            label,
            action: action.kind === 'prepare' ? { kind: action.kind } : action,
          })),
          truncated: items.length > 10,
        })),
      }
    },
    officeReads: officeReadOperations(database, requireCompanyAccess),
    clientWrites: clientWriteOperations(database, requireCompanyAccess),
    estimateWrites: estimateWriteOperations(database, requireCompanyAccess),
    async searchClients(grant, { query, page, order, pageSize }) {
      await requireCompanyAccess(grant)
      // Escape Postgres LIKE metacharacters, including PostgREST's alias (*).
      const literal = query.replace(/[\\%_*]/g, '\\$&')
      const start = page * pageSize
      const clients = database
        .from('clients')
        .select('id,name,created_at')
        .eq('tenant_id', grant.companyId)
      if (query) clients.ilike('name', `%${literal}%`)
      const ordered =
        order === 'newest'
          ? clients.order('created_at', { ascending: false })
          : clients.order('name')
      const { data, error } = await ordered.order('id').range(start, start + pageSize)
      if (error) throw new Error('Could not read clients')
      return data ?? []
    },
    async clientSummary(grant, id) {
      await requireCompanyAccess(grant)
      const { data: row, error } = await database
        .from('clients')
        .select('id,name,created_at')
        .eq('tenant_id', grant.companyId)
        .eq('id', id)
        .is('archived_at', null)
        .maybeSingle()
      if (error) throw new Error('Could not read client')
      if (!row) return null
      const client = z.object({ id: uuid, name: z.string(), created_at: z.string() }).parse(row)
      const { data, error: locationsError } = await database
        .from('service_locations')
        .select('id,name,city')
        .eq('tenant_id', grant.companyId)
        .eq('client_id', client.id)
        .eq('active', true)
        .order('name')
        .order('id')
        .limit(21)
      if (locationsError) throw new Error('Could not read client locations')
      const locations = z
        .array(z.object({ id: uuid, name: z.string(), city: z.string() }))
        .parse(data ?? [])
      return {
        id: client.id,
        name: client.name,
        createdAt: client.created_at,
        url: new URL(`/clientes/${client.id}`, appOrigin).href,
        locations: locations.slice(0, 20),
        hasMoreLocations: locations.length > 20,
      }
    },
    async listAgendaPeriod(grant, { from, to, page }) {
      await requireCompanyAccess(grant)
      const { data, error } = await database
        .rpc('list_office_visits', {
          p_tenant_id: grant.companyId,
          p_from: from,
          p_to: to,
          p_assigned_user_id: null,
          p_page: page,
        })
        .select('id,title,client_name,location_name,status,scheduled_start_at,scheduled_end_at')
      if (error) throw new Error('Could not read visit schedule')
      const rows = z
        .array(
          z.object({
            id: uuid,
            title: z.string(),
            client_name: z.string(),
            location_name: z.string(),
            status: z.string(),
            scheduled_start_at: z.string(),
            scheduled_end_at: z.string(),
          }),
        )
        .parse(data ?? [])
      return rows.map((row) => ({
        id: row.id,
        title: row.title,
        clientName: row.client_name,
        locationName: row.location_name,
        status: row.status,
        startsAt: row.scheduled_start_at,
        endsAt: row.scheduled_end_at,
      }))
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
