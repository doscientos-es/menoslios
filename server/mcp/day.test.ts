import { createClient } from '@supabase/supabase-js'
import { expect, it } from 'vitest'

import { dayOperations } from './day'
import type { MenosLiosMcpGrant } from './menoslios-mcp'

const grant: MenosLiosMcpGrant = {
  userId: crypto.randomUUID(),
  companyId: crypto.randomUUID(),
  scopes: ['visits:day', 'visits:write'],
}
const input = {
  visitId: crypto.randomUUID(),
  suggestion: { workDone: 'Revisión', incidents: '', nextActions: 'Volver', materials: 'Filtro' },
}
const updatedAt = '2026-12-01T10:00:00Z'
function setup() {
  const values = new Map<string, string>()
  const state = { revision: 2, assigned: true, writes: [] as unknown[] }
  const db = createClient('https://fixture.supabase.co', 'fake', {
    auth: { persistSession: false },
    global: {
      fetch: async (url, init) => {
        const path = (typeof url === 'string' ? url : url instanceof URL ? url.href : url.url)
          .split('?')[0]
          ?.split('/')
          .pop()
        const args = JSON.parse(typeof init?.body === 'string' ? init.body : '{}')
        switch (path) {
          case 'memberships':
            return Response.json([{ role: 'technician' }])
          case 'mcp_my_field_report_access':
            return Response.json(true)
          case 'ai_my_visit_report_access':
            return Response.json(state.assigned && args.p_visit === input.visitId)
          case 'service_visits':
            return Response.json({
              title: 'Turno',
              scheduled_start_at: updatedAt,
              updated_at: updatedAt,
            })
          case 'service_visit_reports':
            return Response.json([
              {
                revision: state.revision,
                data: {
                  notes: 'Anterior',
                  checklist: [{ id: 'a', label: 'Verificar', done: true }],
                  recommendations: 'Mantener',
                },
              },
            ])
          case 'transition_service_visit':
            state.writes.push(args)
            return Response.json('in_progress')
          case 'save_service_visit_report':
            state.writes.push(args)
            return Response.json(++state.revision)
          default:
            return new Response(null, { status: 403 })
        }
      },
    },
  })
  const ops = dayOperations(db, {
    async get(k) {
      return values.get(k) ?? null
    },
    async put(k, v) {
      values.set(k, v)
    },
  })
  async function stage() {
    const result = await ops.append(grant, input)
    if (!('confirmationId' in result)) throw Error('Missing proposal')
    return result.confirmationId
  }
  return { ops, state, stage, values }
}
it('appends using the shared Lía formatter, retaining previous data and resisting replay', async () => {
  const { ops, state, stage } = setup()
  const token = await stage()
  expect(state.writes).toEqual([])
  expect(await ops.confirm(grant, token)).toMatchObject({ revision: 3, saved: true })
  expect(state.writes[0]).toMatchObject({
    p_expected_revision: 2,
    p_operation_id: token,
    p_tenant_id: grant.companyId,
    p_data: {
      notes: 'Anterior\n\nRevisión\n\nMaterial utilizado: Filtro',
      next_actions: 'Volver',
      recommendations: 'Mantener',
      checklist: [{ done: true }],
    },
  })
  expect(await ops.confirm(grant, token)).toMatchObject({
    saved: false,
    reason: 'revision_changed',
  })
  expect(state.writes).toHaveLength(1)
})
it('blocks revoked, foreign, stale and expired previews', async () => {
  const { ops, state, stage, values } = setup()
  const token = await stage()
  for (const override of [
    { companyId: crypto.randomUUID() },
    { userId: crypto.randomUUID() },
    { scopes: ['visits:day'] as const },
  ]) {
    await expect(ops.confirm({ ...grant, ...override }, token)).rejects.toThrow()
  }
  state.assigned = false
  await expect(ops.confirm(grant, token)).rejects.toThrow()
  state.assigned = true
  state.revision++
  expect(await ops.confirm(grant, token)).toMatchObject({ saved: false })
  for (const [k, v] of values) values.set(k, JSON.stringify({ ...JSON.parse(v), expires: 0 }))
  await expect(ops.confirm(grant, token)).rejects.toThrow('Expired')
  expect(state.writes).toEqual([])
})
it('binds the start to a version and never fabricates a GPS position', async () => {
  const { ops, state } = setup()
  const start = await ops.start(grant, input.visitId, updatedAt)
  expect(state.writes).toEqual([])
  await ops.confirm(grant, start.confirmationId)
  expect(state.writes).toEqual([
    expect.objectContaining({
      p_expected_updated_at: updatedAt,
      p_next_status: 'in_progress',
      p_start_latitude: null,
      p_start_longitude: null,
    }),
  ])
})
