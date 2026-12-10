import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

import { searchRecords } from '../../src/features/ai/infrastructure/search-records'
import { loadAccountingProjectTargets } from '../../src/features/ledger/infrastructure/accounting-project-repository'
import { loadProjectSummary } from '../../src/features/ledger/infrastructure/accounting-project-summary-repository'
import {
  officeEstimateStatuses,
  officeWorkStatuses,
  type MenosLiosMcpGrant,
  type MenosLiosOfficeReads,
} from './menoslios-mcp'
import { appOrigin } from './pilot-config'

const limit = 10

const estimateRow = z.object({
  id: z.string().uuid(),
  number: z.string().nullable(),
  title: z.string(),
  status: z.enum(officeEstimateStatuses),
  valid_until: z.string().nullable(),
  totalCents: z.number().int().safe().nullable(),
})

const catalogRow = z.object({
  id: z.string().uuid(),
  sku: z.string().nullable(),
  name: z.string(),
  kind: z.enum(['material', 'labor', 'other']),
  unit: z.string(),
  unit_price_cents: z.number().int().safe().nonnegative().nullable(),
})

const inventoryRow = catalogRow.pick({ id: true, sku: true, name: true, unit: true }).extend({
  stock: z.number().finite().nonnegative().nullable(),
})

const workRow = z.object({
  id: z.string().uuid(),
  title: z.string(),
  status: z.enum(officeWorkStatuses),
})

function literalPattern(query: string) {
  return `%${query.replace(/[\\%_*]/g, '\\$&')}%`
}

/** Existing Lía search and tenant-scoped app tables, reduced to the fields these tools need. */
export function officeReadOperations(
  database: SupabaseClient,
  requireCompanyAccess: (grant: MenosLiosMcpGrant) => Promise<void>,
): MenosLiosOfficeReads {
  return {
    async listProjects(grant, query) {
      await requireCompanyAccess(grant)
      const request = database
        .from('accepted_project_overview')
        .select('estimate_id,title,estimate_number,client_name,project_status')
        .eq('tenant_id', grant.companyId)
      if (query) request.ilike('title', literalPattern(query))
      const { data, error } = await request
        .order('accepted_at', { ascending: false })
        .order('estimate_id')
        .limit(limit + 1)
      if (error) throw new Error('Could not read projects')
      const rows = z
        .array(
          z.object({
            estimate_id: z.string().uuid(),
            title: z.string(),
            estimate_number: z.string(),
            client_name: z.string(),
            project_status: z.string(),
          }),
        )
        .parse(data ?? [])
      return {
        projects: rows.slice(0, limit).map((row) => ({
          id: row.estimate_id,
          title: row.title,
          number: row.estimate_number,
          clientName: row.client_name,
          status: row.project_status,
          url: `${appOrigin}/proyectos/${row.estimate_id}`,
        })),
        truncated: rows.length > limit,
      }
    },
    async projectProfitability(grant, projectId) {
      await requireCompanyAccess(grant)
      const { data, error } = await database
        .from('accepted_project_overview')
        .select('estimate_id')
        .eq('tenant_id', grant.companyId)
        .eq('estimate_id', projectId)
        .maybeSingle()
      if (error || !data) throw new Error('Project unavailable')
      const targets = await loadAccountingProjectTargets(grant.companyId, projectId, database)
      const summary = await loadProjectSummary(
        grant.companyId,
        { id: projectId, targets },
        database,
      )
      return { projectId, ...summary }
    },
    async searchEstimates(grant, { query, status, clientId, page = 0 }) {
      await requireCompanyAccess(grant)
      const result = await searchRecords(
        database,
        grant.companyId,
        {
          type: 'presupuestos',
          query: query ?? '',
          status,
          clientId,
        },
        { page, size: 50 },
      )
      return {
        nextPage: result.truncated ? page + 1 : null,
        estimates: estimateRow
          .array()
          .parse(result.matches)
          .map((row) => ({
            id: row.id,
            number: row.number,
            title: row.title,
            status: row.status,
            validUntil: row.valid_until,
            totalCents: row.totalCents,
            url: `${appOrigin}/presupuestos/${row.id}`,
          })),
        truncated: result.truncated,
      }
    },
    async searchCatalog(grant, query) {
      await requireCompanyAccess(grant)
      const result = await searchRecords(database, grant.companyId, { type: 'catalogo', query })
      return {
        items: catalogRow
          .array()
          .parse(result.matches)
          .map((row) => ({
            id: row.id,
            reference: row.sku,
            name: row.name,
            kind: row.kind,
            unit: row.unit,
            unitPriceCents: row.unit_price_cents,
          })),
        truncated: result.truncated,
      }
    },
    async searchInventory(grant, query) {
      await requireCompanyAccess(grant)
      const access = await database.rpc('can_use_procurement', { p_tenant: grant.companyId })
      if (access.error || access.data !== true) throw new Error('Inventory access denied')
      const result = await searchRecords(database, grant.companyId, { type: 'inventario', query })
      return {
        items: inventoryRow
          .array()
          .parse(result.matches)
          .map((row) => ({
            id: row.id,
            reference: row.sku,
            name: row.name,
            unit: row.unit,
            stock: row.stock,
          })),
        truncated: result.truncated,
      }
    },
    async listWork(grant, { query, status, clientId }) {
      await requireCompanyAccess(grant)
      const request = database
        .from('work_orders')
        .select('id,title,status')
        .eq('tenant_id', grant.companyId)
      if (status) request.eq('status', status)
      if (clientId) request.eq('client_id', clientId)
      if (query) request.ilike('title', literalPattern(query))
      const { data, error } = await request
        .order('created_at', { ascending: false })
        .order('id')
        .limit(limit + 1)
      if (error) throw new Error('Could not read work orders')
      const rows = workRow.array().parse(data ?? [])
      return {
        work: rows.slice(0, limit).map((row) => ({
          ...row,
          url: `${appOrigin}/trabajos/${row.id}`,
        })),
        truncated: rows.length > limit,
      }
    },
  }
}
