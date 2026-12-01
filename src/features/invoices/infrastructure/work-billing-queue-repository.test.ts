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
        estimate_publications: [{ estimate_id: 'quote', total: 13000 }],
        invoice_milestone_drafts: [
          { id: 'draft', milestone_id: 'stage', total_cents: 13000, status: 'draft' },
        ],
      }
      return Response.json(rows[url.pathname.split('/').at(-1) ?? ''] ?? [])
    })
    await expect(listWorkBillingQueue('tenant1', 0, 'work')).resolves.toEqual({
      hasNext: false,
      items: [
        {
          id: 'work',
          title: 'Reparación',
          clientName: 'Cliente de prueba',
          completedAt: '2026-12-01',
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
    ).toBe('estimate_id,total:snapshot->agreement->price->totalCents')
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
