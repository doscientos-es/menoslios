import { createClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { listWorkBillingQueue } from './work-billing-queue-repository'

const fixture = vi.hoisted(() => ({ fetch: vi.fn<typeof fetch>() }))
vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () =>
    createClient('https://unit.test', 'fake-test-key', {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: fixture.fetch },
    }),
}))

describe('completed-work billing adapter', () => {
  beforeEach(() => {
    fixture.fetch.mockReset()
  })
  it('reads only tenant-scoped evidence for the selected completed work', async () => {
    fixture.fetch.mockImplementation(async (input) => {
      const url = new URL(new Request(input).url)
      const rows: Record<string, unknown> = {
        work_orders: [
          {
            id: 'work',
            title: 'Reparación',
            client_id: 'client',
            origin_estimate_id: 'quote',
            actual_end_at: '2026-12-01',
          },
        ],
        clients: [{ id: 'client', name: 'Cliente de prueba' }],
        estimates: [
          { id: 'quote', client_id: 'client', status: 'accepted', conversion_destination: 'work' },
        ],
        estimate_milestones: [
          { id: 'stage', estimate_id: 'quote', label: 'Pago final', percent: 100, position: 1 },
        ],
        estimate_publications: [
          {
            estimate_id: 'quote',
            total: 13000,
            snapshot: {
              estimate: {
                estimate_lines: [{ description: 'Instalación', quantity: 1, unit: 'ud' }],
              },
            },
          },
        ],
        invoice_milestone_drafts: [
          { id: 'draft', milestone_id: 'stage', total_cents: 13000, status: 'draft' },
        ],
        service_visits: [
          { id: 'visit-a', work_order_id: 'work', status: 'completed' },
          { id: 'visit-b', work_order_id: 'work', status: 'completed' },
          { id: 'visit-c', work_order_id: 'work', status: 'scheduled' },
        ],
        service_visit_field_entries: [
          {
            id: 'labor-old',
            work_order_id: 'work',
            kind: 'labor',
            description: 'Ajuste',
            quantity: 60,
            unit: 'min',
            supersedes_id: null,
            office_review_requested: false,
          },
          {
            id: 'labor-new',
            work_order_id: 'work',
            kind: 'labor',
            description: 'Ajuste',
            quantity: 45,
            unit: 'min',
            supersedes_id: 'labor-old',
            office_review_requested: false,
          },
          {
            id: 'material',
            work_order_id: 'work',
            kind: 'material',
            description: 'Junta',
            quantity: 2,
            unit: 'ud',
            supersedes_id: null,
            office_review_requested: true,
          },
        ],
        service_visit_report_versions: [
          { id: 'report-1', visit_id: 'visit-a', version: 1 },
          { id: 'report-2', visit_id: 'visit-a', version: 2 },
        ],
        service_visit_report_reviews: [{ report_version_id: 'report-2' }],
        service_visit_billing_reviews: [{ visit_id: 'visit-a', status: 'included' }],
      }
      return Response.json(rows[url.pathname.split('/').at(-1) ?? ''] ?? [])
    })
    await expect(listWorkBillingQueue('tenant1', 0, 'work')).resolves.toEqual({
      hasNext: false,
      summary: {
        total: 1,
        ready: 0,
        inReview: 1,
        blocked: 0,
        oldestActionableAt: '2026-12-01',
        analysed: 1,
        truncated: false,
      },
      items: [
        {
          id: 'work',
          title: 'Reparación',
          clientName: 'Cliente de prueba',
          completedAt: '2026-12-01',
          evidence: {
            budgetLines: [{ description: 'Instalación', quantity: 1, unit: 'ud' }],
            laborMinutes: 45,
            materials: [{ description: 'Junta', quantity: 2, unit: 'ud' }],
            materialsPendingReview: 1,
            completedVisits: 2,
            incompleteVisits: 1,
            missingReports: 1,
            unreviewedReports: 0,
            pendingBillingDecisions: 1,
          },
          items: [
            {
              key: 'stage',
              label: 'Pago final',
              action: { kind: 'review', draftId: 'draft', totalCents: 13000, source: 'milestone' },
            },
          ],
        },
      ],
    })
    const requests = fixture.fetch.mock.calls.map((args) => new Request(...args))
    expect(requests.length).toBeGreaterThan(1)
    expect(requests.every(({ method }) => method === 'GET')).toBe(true)
    const urls = requests.map(({ url }) => new URL(url))
    expect(urls.every(({ searchParams }) => searchParams.get('tenant_id') === 'eq.tenant1')).toBe(
      true,
    )
    expect(urls[0]?.searchParams.get('status')).toBe('eq.completed')
    expect(urls[0]?.searchParams.get('id')).toBe('eq.work')
    expect(
      urls
        .find(({ pathname }) => pathname.endsWith('/estimate_publications'))
        ?.searchParams.get('select'),
    ).toBe('estimate_id,total:snapshot->agreement->price->totalCents,snapshot')
  })

  it('does not infer an empty queue when the source evidence fails', async () => {
    fixture.fetch.mockImplementation(async (input) => {
      const url = new URL(new Request(input).url)
      if (url.pathname.endsWith('/work_orders'))
        return Response.json([
          { id: 'work', title: 'Reparación', client_id: 'client', origin_estimate_id: null },
        ])
      return Response.json({ message: 'connection failed' }, { status: 400 })
    })
    await expect(listWorkBillingQueue('tenant1')).rejects.toThrow('connection failed')
  })
})
