import { beforeEach, expect, it, vi } from 'vitest'

import { createReviewedWork } from './mcp-work-review'

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({ rpc }),
}))

const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`
beforeEach(() => rpc.mockReset())

it('uses the review id as the repeat-safe creation id and does not schedule', async () => {
  rpc.mockResolvedValue({ data: id(5), error: null })
  const review = {
    tenantId: id(1),
    reviewId: id(2),
    clientId: id(3),
    locationId: id(4),
    title: 'Reparar puerta',
    summary: 'Ajustar bisagras.',
    kind: 'repair' as const,
  }
  expect(await createReviewedWork(review)).toBe(id(5))
  expect(await createReviewedWork(review)).toBe(id(5))
  expect(rpc.mock.calls).toEqual(
    Array(2).fill([
      'create_manual_work_order',
      {
        p_tenant_id: review.tenantId,
        p_operation_id: review.reviewId,
        p_client_id: review.clientId,
        p_location_id: review.locationId,
        p_asset_id: null,
        p_title: review.title,
        p_description: review.summary,
        p_kind: review.kind,
      },
    ]),
  )
})
