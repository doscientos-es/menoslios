import { beforeEach, expect, it, vi } from 'vitest'

import { confirmEstimateEmail, loadEstimateEmailReview } from './estimate-email-review'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({ functions: { invoke } }),
}))

const review = {
  number: 'P-15',
  title: 'Cambiar filtros',
  totalCents: 2300,
  draft: true,
  subject: 'Presupuesto P-15',
  channel: 'email' as const,
  to: 'cliente@example.test',
  token: 'fixture-review-token',
}

beforeEach(() => invoke.mockReset())

it('loads a read-only review on the new function, never the legacy sender', async () => {
  invoke.mockResolvedValueOnce({ data: review })
  await expect(loadEstimateEmailReview('tenant', 'estimate')).resolves.toEqual(review)
  expect(invoke).toHaveBeenCalledExactlyOnceWith('review-estimate-email', {
    body: { tenantId: 'tenant', id: 'estimate', action: { mode: 'preview' } },
  })
})

it('confirms only a pinned token and rejects a different recipient in the response', async () => {
  invoke.mockResolvedValueOnce({ data: { to: 'otro@example.test' } })
  await expect(confirmEstimateEmail('tenant', 'estimate', review)).rejects.toMatchObject({
    code: 'unavailable',
  })
  expect(invoke).toHaveBeenCalledExactlyOnceWith('review-estimate-email', {
    body: {
      tenantId: 'tenant',
      id: 'estimate',
      action: { mode: 'confirm', token: review.token },
    },
  })
})
