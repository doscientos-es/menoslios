import { z } from 'zod'

import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

import { proformaSchema, proformaSummarySchema, type ProformaDraft } from '../domain/proforma'

const table = 'customer_proformas'
const summary = 'id,number,concept,total_cents,recipient,cancelled_at'
export const proformaPageSize = 25

export async function listProformas(tenantId: string, page: number) {
  const from = page * proformaPageSize
  const { data, error } = await createBrowserSupabaseClient()
    .from(table)
    .select(summary)
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(from, from + proformaPageSize)
  if (error) throw error
  const rows = proformaSummarySchema.array().parse(data)
  return { rows: rows.slice(0, proformaPageSize), hasNext: rows.length > proformaPageSize }
}

export async function getProforma(tenantId: string, id: string) {
  const { data, error } = await createBrowserSupabaseClient()
    .from(table)
    .select(
      `${summary},client_id,estimate_id,milestone_id,estimate_number,vat_rate,document_date,valid_until,payment_instructions,customer_reference,issuer`,
    )
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  return data ? proformaSchema.parse(data) : null
}

export async function prepareProforma(
  input: ProformaDraft & {
    tenantId: string
    operationId: string
    estimateId?: string
    milestoneId?: string
  },
) {
  const { data, error } = await createBrowserSupabaseClient().rpc('prepare_customer_proforma', {
    p_tenant: input.tenantId,
    p_id: input.operationId,
    p_client: input.clientId,
    p_estimate: input.estimateId ?? null,
    p_milestone: input.milestoneId ?? null,
    p_concept: input.concept,
    p_total_cents: input.amount,
    p_vat_rate: input.vat,
    p_valid_until: input.validUntil || null,
    p_payment_instructions: input.instructions,
    p_customer_reference: input.customerReference,
  })
  if (error) throw error
  return z.string().uuid().parse(data)
}

export async function cancelProforma(tenantId: string, id: string) {
  const { error } = await createBrowserSupabaseClient().rpc('cancel_customer_proforma', {
    p_tenant: tenantId,
    p_id: id,
  })
  if (error) throw error
}
