import { createClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { listProjectDraftInvoices, listProjectIssuedInvoices } from './project-invoice-repository'

const stub = vi.hoisted(() => ({ client: vi.fn(), fetch: vi.fn() }))
vi.mock('@/shared/lib/supabase/client', () => ({ createBrowserSupabaseClient: stub.client }))

const scope = {
  tenantId: '00000000-0000-0000-0000-000000000001',
  estimateId: '00000000-0000-0000-0000-000000000002',
  workOrderId: '00000000-0000-0000-0000-000000000003',
  contractId: '00000000-0000-0000-0000-000000000004',
}
const signal = new AbortController().signal
const args = (call = 0) => new URL(String(stub.fetch.mock.calls[call]?.[0])).searchParams
const response = (rows: unknown[]) =>
  new Response(JSON.stringify(rows), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })

beforeEach(() => {
  vi.resetAllMocks()
  stub.fetch.mockImplementation(() => Promise.resolve(response([])))
  stub.client.mockReturnValue(
    createClient('https://project-fixture.invalid', 'synthetic-key', {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: stub.fetch },
    }),
  )
})

describe('project invoice scope', () => {
  it('uses one bounded invoice query for exact origins and current visit coverage', async () => {
    await listProjectIssuedInvoices(scope, 2, signal)

    expect(stub.fetch).toHaveBeenCalledTimes(1)
    const query = args()
    expect(query.get('tenant_id')).toBe('eq.' + scope.tenantId)
    expect(query.get('status')).toBe('eq.issued')
    expect(query.get('select')).toContain('extra:work_order_extras!invoices_work_extra_tenant_fk()')
    expect(query.get('select')).toContain(
      'period:contract_billing_periods!invoices_contract_period_tenant_fk()',
    )
    expect(query.get('select')).toContain(
      'service_visit_billing_reviews!service_visit_billing_reviews_coverage_invoice_fk(visit:service_visits!inner(id))',
    )
    expect(query.get('extra.work_order_id')).toBe('eq.' + scope.workOrderId)
    expect(query.get('work_visit.visit.work_order_id')).toBe('eq.' + scope.workOrderId)
    expect(query.get('period.contract_id')).toBe('eq.' + scope.contractId)
    expect(query.get('contract_visit.visit.contract_id')).toBe('eq.' + scope.contractId)
    expect(query.get('or')).toBe(
      '(estimate_id.eq.' +
        scope.estimateId +
        ',extra.not.is.null,work_visit.not.is.null,period.not.is.null,contract_visit.not.is.null)',
    )
    expect(query.has('client_id')).toBe(false)
    expect(query.get('order')).toBe('issued_at.desc,id.desc')
    expect(query.get('offset')).toBe('20')
    expect(query.get('limit')).toBe('11')
  })

  it('does not open a client-wide query if only the estimate exists', async () => {
    const data = Array.from({ length: 11 }, (_, i) => ({ id: String(i) }))
    stub.fetch.mockResolvedValueOnce(response(data))
    const result = await listProjectIssuedInvoices(
      { ...scope, workOrderId: null, contractId: null },
      0,
      signal,
    )
    expect(args().get('or')).toBe('(estimate_id.eq.' + scope.estimateId + ')')
    expect(args().get('select')).not.toContain('coverage')
    expect(result.items.map((row) => row.id)).toEqual(data.slice(0, 10).map((row) => row.id))
    expect(result.hasMore).toBe(true)
  })

  it('rejects a malformed estimate filter before any request', async () => {
    await expect(
      listProjectIssuedInvoices({ ...scope, estimateId: 'not-an-id' }, 0, signal),
    ).rejects.toThrow('Identificador')
    expect(stub.fetch).not.toHaveBeenCalled()
  })

  it('reads each open draft source by its own scoped parent, with a merged cap', async () => {
    stub.fetch.mockImplementation((input) => {
      const table = new URL(String(input)).pathname.split('/').at(-1)
      const day =
        table === 'invoice_milestone_drafts' ? 1 : table === 'invoice_work_extra_drafts' ? 2 : 3
      return Promise.resolve(
        response(
          Array.from({ length: 5 }, (_, i) => ({
            id: table + '-' + i,
            created_at: '2026-12-0' + day + 'T09:00:00Z',
          })),
        ),
      )
    })
    const offsets = { milestone: 2, work_extra: 4, contract_period: 6 }
    const result = await listProjectDraftInvoices(scope, offsets, signal)
    expect(stub.fetch).toHaveBeenCalledTimes(3)
    const filters = [
      ['estimate_id', scope.estimateId],
      ['work_order_id', scope.workOrderId],
      ['contract_id', scope.contractId],
    ]
    for (const [i, [key, value]] of filters.entries()) {
      expect(args(i).get('tenant_id')).toBe('eq.' + scope.tenantId)
      expect(args(i).get('status')).toBe('eq.draft')
      expect(args(i).get(String(key))).toBe('eq.' + value)
      expect(args(i).get('limit')).toBe('11')
      expect(args(i).get('offset')).toBe(String(Object.values(offsets)[i]))
    }
    expect(result.items).toHaveLength(10)
    expect(result.items.map((x) => x.source)).toEqual([
      ...Array.from({ length: 5 }, () => 'contract_period'),
      ...Array.from({ length: 5 }, () => 'work_extra'),
    ])
    expect(result.nextOffsets).toEqual({ milestone: 2, work_extra: 9, contract_period: 11 })
  })
})
