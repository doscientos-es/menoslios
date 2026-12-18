import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

import { appendVisitReportSuggestion } from '../../src/features/visits/domain/visit-report-ai-draft'
import { onlyFieldReport, pilotFieldReportAccess } from './field-consent'
import type { MenosLiosMcpGrant } from './menoslios-mcp'
import { pilotCompanyAccess } from './pilot-supabase'
import {
  hasVisitReportAccess,
  visitReportConnectionRole,
  visitReportStageInput,
  type VisitReportReviewStore,
} from './visit-report-review'

const id = z.string().uuid()
const action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), visitId: id, updatedAt: z.string() }),
  z.object({
    action: z.literal('append'),
    visitId: id,
    revision: z.number().int().nonnegative(),
    suggestion: visitReportStageInput.innerType().shape.suggestion,
  }),
])
const pending = z.object({ expires: z.number(), change: action })
const report = z.object({
  revision: z.number().int().positive(),
  data: z
    .object({
      notes: z.string(),
      checklist: z.array(z.unknown()),
      next_actions: z.string().default(''),
    })
    .passthrough(),
})
const visit = z.object({
  id,
  title: z.string(),
  client_name: z.string(),
  location_name: z.string().nullable(),
  address: z.string().nullable(),
  timezone: z.string(),
  scheduled_start_at: z.string(),
  scheduled_end_at: z.string(),
  status: z.string(),
  priority: z.string(),
  notes: z.string().nullable(),
  updated_at: z.string(),
})
export function dayOperations(db: SupabaseClient, store: VisitReportReviewStore) {
  async function access(g: MenosLiosMcpGrant, visitId?: string, write = false) {
    if (!g.scopes.includes('visits:day') || (write && !g.scopes.includes('visits:write')))
      throw Error('Scope')
    const role = await visitReportConnectionRole(db, g.companyId, g.userId)
    const allowed =
      role === 'office'
        ? await pilotCompanyAccess(db, g.companyId, g.userId)
        : role === 'assigned' &&
          onlyFieldReport(g.scopes).length === g.scopes.length &&
          (await pilotFieldReportAccess(db, g.companyId))
    if (!allowed || (visitId && !(await hasVisitReportAccess(db, g.companyId, visitId))))
      throw Error('Access')
    return role
  }
  async function current(g: MenosLiosMcpGrant, visitId: string) {
    const { data, error } = await db
      .from('service_visit_reports')
      .select('revision,data')
      .eq('tenant_id', g.companyId)
      .eq('visit_id', visitId)
      .maybeSingle()
    if (error) throw Error('Report')
    return data
      ? report.parse(data)
      : { revision: 0, data: { notes: '', checklist: [], next_actions: '' } }
  }
  const key = (g: MenosLiosMcpGrant, token: string) =>
    ['day-v1', g.companyId, g.userId, token].join(':')
  async function stage(g: MenosLiosMcpGrant, change: z.infer<typeof action>) {
    const confirmationId = crypto.randomUUID()
    const expires = Date.now() + 300000
    await store.put(key(g, confirmationId), JSON.stringify({ change, expires }), {
      expirationTtl: 300,
    })
    return { confirmationId, expiresAt: new Date(expires).toISOString(), change, saved: false }
  }
  return {
    async day(g: MenosLiosMcpGrant, day: string, page: number) {
      const role = await access(g)
      const args = { p_tenant_id: g.companyId, p_from: day, p_to: day }
      const req =
        role === 'office'
          ? db.rpc('list_office_visits', { ...args, p_assigned_user_id: null, p_page: page })
          : db.rpc('my_assigned_visits', args).range(page * 50, page * 50 + 49)
      const { data, error } = await req.select(
        'id,title,client_name,location_name,address,timezone,scheduled_start_at,scheduled_end_at,status,priority,notes,updated_at',
      )
      if (error) throw Error('Agenda')
      const rows = visit.array().parse(data)
      return {
        day,
        page,
        nextPage: rows.length === 50 ? page + 1 : null,
        visits: rows.map(({ notes, ...row }) => ({
          ...row,
          notes: notes?.slice(0, 500),
          notesTruncated: (notes?.length ?? 0) > 500,
        })),
      }
    },
    async read(g: MenosLiosMcpGrant, visitId: string) {
      await access(g, visitId)
      return { visitId, ...(await current(g, visitId)) }
    },
    async start(g: MenosLiosMcpGrant, visitId: string, updatedAt: string) {
      await access(g, visitId, true)
      const { data, error } = await db
        .from('service_visits')
        .select('title,scheduled_start_at,updated_at')
        .eq('tenant_id', g.companyId)
        .eq('id', visitId)
        .eq('status', 'scheduled')
        .eq('updated_at', updatedAt)
        .single()
      if (error || !data) throw Error('Visit')
      return {
        title: data.title,
        startsAt: data.scheduled_start_at,
        ...(await stage(g, { action: 'start', visitId, updatedAt: data.updated_at })),
      }
    },
    async append(g: MenosLiosMcpGrant, input: z.input<typeof visitReportStageInput>) {
      const { visitId, suggestion } = visitReportStageInput.parse(input)
      await access(g, visitId, true)
      const { revision, data } = await current(g, visitId)
      const preview = appendVisitReportSuggestion(data, suggestion)
      if (!preview.withinLimit || !preview.changed)
        return { saved: false, reason: preview.changed ? 'limit' : 'unchanged' }
      return { preview, ...(await stage(g, { action: 'append', visitId, revision, suggestion })) }
    },
    async confirm(g: MenosLiosMcpGrant, confirmationId: string) {
      const item = pending.parse(
        JSON.parse((await store.get(key(g, id.parse(confirmationId)))) ?? 'null'),
      )
      if (item.expires <= Date.now()) throw Error('Expired')
      const c = item.change
      await access(g, c.visitId, true)
      const common = {
        p_tenant_id: g.companyId,
        p_visit_id: c.visitId,
        p_operation_id: confirmationId,
      }
      if (c.action === 'start') {
        const { data, error } = await db.rpc('transition_service_visit', {
          ...common,
          p_expected_updated_at: c.updatedAt,
          p_next_status: 'in_progress',
          p_reason: '',
          p_start_latitude: null,
          p_start_longitude: null,
        })
        if (error || data !== 'in_progress') throw Error('Start')
        return { visitId: c.visitId, status: data, saved: true }
      }
      const { revision, data } = await current(g, c.visitId)
      if (c.revision !== revision) return { saved: false, reason: 'revision_changed', revision }
      const next = appendVisitReportSuggestion(data, c.suggestion)
      if (!next.withinLimit || !next.changed) throw Error('Invalid')
      const saved = await db.rpc('save_service_visit_report', {
        ...common,
        p_expected_revision: revision,
        p_data: { ...data, notes: next.notes, next_actions: next.nextActions },
      })
      if (saved.error || Number(saved.data) !== revision + 1) throw Error('Save')
      return { visitId: c.visitId, revision: revision + 1, saved: true }
    },
  }
}
