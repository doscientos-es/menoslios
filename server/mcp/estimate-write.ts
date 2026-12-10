import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

import type { MenosLiosMcpGrant } from './menoslios-mcp'
import { appOrigin } from './pilot-config'

const line = z
  .object({
    description: z.string().trim().min(1).max(200),
    kind: z.enum(['material', 'labor', 'other']),
    unit: z.string().trim().min(1).max(24),
    quantity: z.number().finite().positive().max(999999999.999).multipleOf(0.001),
    unitPriceCents: z.number().int().nonnegative().max(99999999999),
  })
  .strict()
export const createEstimateInput = z
  .object({
    operationId: z
      .string()
      .uuid()
      .describe('UUID estable de esta creación; reutilízalo al reintentar.'),
    clientId: z.string().uuid(),
    title: z.string().trim().min(1).max(200),
    validUntil: z.string().date(),
    vatRate: z.number().min(0).max(100),
    lines: z.array(line).min(1).max(50),
  })
  .strict()
export const updateEstimateInput = z
  .object({
    estimateId: z.string().uuid(),
    changes: z
      .object({
        title: z.string().trim().min(1).max(200).optional(),
        validUntil: z.string().date().optional(),
        vatRate: z.number().min(0).max(100).optional(),
        clauses: z.string().trim().max(4000).optional(),
      })
      .strict()
      .refine((value) => Object.keys(value).length > 0),
  })
  .strict()
export const editLineInput = z
  .object({
    estimateId: z.string().uuid(),
    lineId: z.string().uuid(),
    changes: line
      .pick({ description: true, unit: true, quantity: true, unitPriceCents: true })
      .partial()
      .strict()
      .refine((value) => Object.keys(value).length > 0),
  })
  .strict()
export type EstimateWrites = {
  detail(grant: MenosLiosMcpGrant, estimateId: string): Promise<Record<string, unknown>>
  updateLine(
    grant: MenosLiosMcpGrant,
    input: z.infer<typeof editLineInput>,
  ): Promise<Record<string, unknown>>
  create(
    grant: MenosLiosMcpGrant,
    input: z.infer<typeof createEstimateInput>,
  ): Promise<Record<string, unknown>>
  update(
    grant: MenosLiosMcpGrant,
    input: z.infer<typeof updateEstimateInput>,
  ): Promise<Record<string, unknown>>
}
export function estimateWriteOperations(
  db: SupabaseClient,
  requireAccess: (grant: MenosLiosMcpGrant) => Promise<void>,
): EstimateWrites {
  const result = (id: string) => ({ estimateId: id, url: `${appOrigin}/presupuestos/${id}` })
  return {
    async detail(grant, estimateId) {
      await requireAccess(grant)
      const response = await db
        .from('estimates')
        .select(
          'id,title,status,estimate_lines(id,description,kind,unit,quantity,unit_price_cents)',
        )
        .eq('tenant_id', grant.companyId)
        .eq('id', estimateId)
        .limit(501, { referencedTable: 'estimate_lines' })
        .maybeSingle()
      if (response.error || !response.data) throw new Error('Estimate unavailable')
      const parsed = z
        .object({
          id: z.string().uuid(),
          title: z.string(),
          status: z.string(),
          estimate_lines: z.array(
            z.object({
              id: z.string().uuid(),
              description: z.string(),
              kind: z.string(),
              unit: z.string(),
              quantity: z.number(),
              unit_price_cents: z.number(),
            }),
          ),
        })
        .parse(response.data)
      return {
        estimateId: parsed.id,
        title: parsed.title,
        status: parsed.status,
        lines: parsed.estimate_lines.slice(0, 500).map((row) => ({
          id: row.id,
          description: row.description,
          kind: row.kind,
          unit: row.unit,
          quantity: row.quantity,
          unitPriceCents: row.unit_price_cents,
        })),
        truncated: parsed.estimate_lines.length > 500,
      }
    },
    async updateLine(grant, input) {
      await requireAccess(grant)
      const saved = await db.rpc('mcp_update_estimate_line', {
        p_tenant: grant.companyId,
        p_estimate: input.estimateId,
        p_line: input.lineId,
        p_changes: input.changes,
      })
      if (saved.error || saved.data !== input.lineId) throw new Error('Could not update line')
      return result(input.estimateId)
    },
    async create(grant, input) {
      await requireAccess(grant)
      const saved = await db.rpc('mcp_create_estimate_draft', {
        p_tenant: grant.companyId,
        p_id: input.operationId,
        p_client: input.clientId,
        p_title: input.title,
        p_valid_until: input.validUntil,
        p_vat: input.vatRate,
        p_lines: input.lines,
      })
      if (saved.error || saved.data !== input.operationId)
        throw new Error('Could not create estimate')
      return result(input.operationId)
    },
    async update(grant, { estimateId, changes }) {
      await requireAccess(grant)
      const patch = {
        ...(changes.title !== undefined && { title: changes.title }),
        ...(changes.validUntil !== undefined && { valid_until: changes.validUntil }),
        ...(changes.vatRate !== undefined && { vat_rate: changes.vatRate }),
        ...(changes.clauses !== undefined && { clauses: changes.clauses }),
      }
      const saved = await db
        .from('estimates')
        .update(patch)
        .eq('tenant_id', grant.companyId)
        .eq('id', estimateId)
        .eq('status', 'draft')
        .select('id')
        .maybeSingle()
      if (saved.error || !saved.data) throw new Error('Draft unavailable')
      return result(estimateId)
    },
  }
}
