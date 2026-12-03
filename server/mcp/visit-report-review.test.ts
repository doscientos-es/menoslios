import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'

import {
  mcpVisitReportPagePath,
  mcpVisitReportScope,
} from '../../src/shared/domain/mcp-visit-report'
import { createVisitReportOperations, getVisitReportReview } from './visit-report-review'

const companyId = '00000000-0000-4000-8000-000000000001'
const userId = '00000000-0000-4000-8000-000000000002'
const visitId = '00000000-0000-4000-8000-000000000003'
const otherId = '00000000-0000-4000-8000-000000000004'
const grant = { companyId, userId, scopes: [mcpVisitReportScope] } as const
const input = {
  visitId,
  suggestion: {
    workDone: 'Revisión ficticia.',
    incidents: '',
    nextActions: 'Verificar en la siguiente visita.',
    duration: '45 min',
    materials: '',
  },
}

function fixture() {
  const values = { role: 'owner', identity: userId, eligible: true }
  const lookup = {
    select: vi.fn(() => lookup),
    in: vi.fn(() => lookup),
    limit: vi.fn(async () => ({
      data: [
        {
          id: visitId,
          title: 'Revisión ficticia',
          status: 'scheduled',
          scheduled_start_at: '2030-01-21T08:00:00Z',
          scheduled_end_at: '2030-01-21T09:00:00Z',
          notes: 'never returned',
        },
        {
          id: otherId,
          title: 'Not available',
          status: 'in_progress',
          scheduled_start_at: '2030-01-21T08:00:00Z',
          scheduled_end_at: '2030-01-21T09:00:00Z',
        },
      ],
      error: null,
    })),
  }
  const membershipQuery = {
    select: vi.fn(() => membershipQuery),
    eq: vi.fn(() => membershipQuery),
    maybeSingle: vi.fn(async () => ({
      data: values.role ? { role: values.role } : null,
      error: null,
    })),
  }
  const db = {
    from: vi.fn((table: string) => {
      if (table !== 'memberships') throw new Error('Unexpected database call')
      return membershipQuery
    }),
    rpc: vi.fn((name: string, args: Record<string, unknown>) => {
      if (name === 'list_office_visits' || name === 'my_assigned_visits') return lookup
      if (name === 'ai_my_visit_report_access')
        return Promise.resolve({
          data: values.eligible && args.p_visit === visitId && args.p_tenant === companyId,
          error: null,
        })
      throw new Error('Unexpected RPC call')
    }),
    auth: {
      getUser: vi.fn(async () => ({ data: { user: { id: values.identity } }, error: null })),
    },
  } as unknown as SupabaseClient
  const rows = new Map<string, string>()
  const store = {
    get: vi.fn(async (key: string) => rows.get(key) ?? null),
    put: vi.fn(async (key: string, value: string) => {
      rows.set(key, value)
    }),
  }
  const tool = createVisitReportOperations(db, store)
  return { db, store, lookup, values, tool }
}

function reviewLink(raw: string) {
  const url = new URL(raw)
  const reviewId = url.searchParams.get('review')
  if (!reviewId) throw new Error('Review link is missing its ID')
  return { url, reviewId }
}

describe('temporary MCP visit report proposals', () => {
  it('creates only a short-lived review link and keeps a structured proposal out of the URL', async () => {
    const { db, store, tool, values } = fixture()
    values.role = 'technician'
    const { url, reviewId } = reviewLink((await tool.prepareVisitReport(grant, input)).reviewUrl)
    expect(url.origin).toBe('https://app.menoslios.com')
    expect(url.pathname).toBe(mcpVisitReportPagePath)
    expect(Array.from(url.searchParams.keys())).toEqual(['review'])
    expect(store.put).toHaveBeenCalledWith(
      expect.stringContaining(`${userId}:${companyId}:${reviewId}`),
      expect.any(String),
      { expirationTtl: 900 },
    )
    expect(db.rpc).toHaveBeenCalledExactlyOnceWith('ai_my_visit_report_access', {
      p_tenant: companyId,
      p_visit: visitId,
    })
    await expect(getVisitReportReview(db, store, { reviewId, companyId }, 'jwt')).resolves.toEqual(
      input,
    )
  })

  it("does not reopen another user's or company's review, or after loss of visit access or expiration", async () => {
    const { db, store, tool, values } = fixture()
    const { reviewId } = reviewLink((await tool.prepareVisitReport(grant, input)).reviewUrl)
    const review = { reviewId, companyId }
    values.identity = otherId
    await expect(getVisitReportReview(db, store, review, 'jwt')).resolves.toBeNull()
    values.identity = userId
    await expect(
      getVisitReportReview(db, store, { reviewId, companyId: otherId }, 'jwt'),
    ).resolves.toBeNull()
    values.eligible = false
    await expect(getVisitReportReview(db, store, review, 'jwt')).resolves.toBeNull()
    values.eligible = true
    await expect(
      getVisitReportReview(db, store, review, 'jwt', Date.now() + 901_000),
    ).resolves.toBeNull()
  })

  it('separates technician lookup from office and filters by current visit permission', async () => {
    const { db, tool, lookup, values } = fixture()
    const day = '2030-01-21'
    const result = await tool.listEligibleVisits(grant, day)
    expect(db.rpc).toHaveBeenCalledWith('list_office_visits', {
      p_tenant_id: companyId,
      p_from: day,
      p_to: day,
      p_assigned_user_id: null,
      p_page: 0,
    })
    expect(lookup.select).toHaveBeenCalledWith(
      'id,title,status,scheduled_start_at,scheduled_end_at',
    )
    expect(result.visits).toEqual([
      {
        visitId,
        title: 'Revisión ficticia',
        startsAt: '2030-01-21T08:00:00Z',
        endsAt: '2030-01-21T09:00:00Z',
      },
    ])
    values.role = 'technician'
    expect(await tool.listEligibleVisits(grant, day)).toEqual(result)
    expect(db.rpc).toHaveBeenCalledWith('my_assigned_visits', {
      p_tenant_id: companyId,
      p_from: day,
      p_to: day,
    })
    await expect(
      tool.listEligibleVisits({ ...grant, scopes: ['office:read', mcpVisitReportScope] }, day),
    ).rejects.toThrow('access denied')
  })

  it('never stages if scope, assignment or a concrete structured proposal is missing', async () => {
    const { tool, store, values } = fixture()
    await expect(
      tool.prepareVisitReport({ ...grant, scopes: ['agenda:read'] }, input),
    ).rejects.toThrow('access denied')
    await expect(tool.prepareVisitReport(grant, { ...input, visitId: otherId })).rejects.toThrow(
      'access denied',
    )
    values.role = 'user'
    values.eligible = false
    await expect(tool.prepareVisitReport(grant, input)).rejects.toThrow('access denied')
    values.eligible = true
    await expect(
      tool.prepareVisitReport(grant, {
        visitId,
        suggestion: { workDone: '', incidents: '', nextActions: '' },
      }),
    ).rejects.toThrow()
    expect(store.put).not.toHaveBeenCalled()
  })
})
