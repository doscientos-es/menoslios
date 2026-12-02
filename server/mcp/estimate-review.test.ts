import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { getEstimateReview, stageEstimateReview } from './estimate-review'
import { pilotCompanyAccess } from './pilot-supabase'

vi.mock('./pilot-supabase', () => ({ pilotCompanyAccess: vi.fn(async () => true) }))
const session = {
  userId: '00000000-0000-4000-8000-000000000001',
  companyId: '00000000-0000-4000-8000-000000000002',
  scopes: ['estimates:draft'] as const,
}
const clientId = '00000000-0000-4000-8000-000000000003'
const otherId = '00000000-0000-4000-8000-000000000004'
const proposal = {
  title: 'Revisión de caldera',
  clientId,
  suggestion: {
    message: 'Revisar el precio antes de guardar.',
    lines: [
      {
        description: 'Desplazamiento',
        details: null,
        kind: 'labor' as const,
        unit: 'h',
        quantity: 1,
        unitPriceCents: null,
      },
    ],
  },
}

function fixture() {
  let userId = session.userId
  const rows = new Map<string, string>()
  const db = {
    from: vi.fn(() => query),
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: userId } }, error: null })) },
  } as unknown as SupabaseClient
  const query = {
    select: vi.fn((_fields: string) => query),
    eq: vi.fn((_field: string, _value: string) => query),
    maybeSingle: vi.fn(async () => ({ data: { id: clientId }, error: null })),
  }
  return {
    db,
    query,
    asUser: (id: string) => {
      userId = id
    },
    store: {
      get: vi.fn(async (key: string) => rows.get(key) ?? null),
      put: vi.fn(async (key: string, value: string) => {
        rows.set(key, value)
      }),
    },
  }
}

afterEach(() => {
  vi.useRealTimers()
  vi.mocked(pilotCompanyAccess).mockResolvedValue(true)
})

describe('temporary MCP estimates', () => {
  it('only stages an expiring proposal for a client in the granted tenant, without saving a budget', async () => {
    const { db, store, query } = fixture()
    const { reviewUrl } = await stageEstimateReview(db, store, session, proposal)
    expect(db.from).toHaveBeenCalledExactlyOnceWith('clients')
    expect(query.eq.mock.calls).toEqual([
      ['tenant_id', session.companyId],
      ['id', clientId],
    ])
    expect(store.put).toHaveBeenCalledWith(expect.any(String), expect.any(String), {
      expirationTtl: 900,
    })
    expect(reviewUrl).not.toContain(clientId)
    expect(reviewUrl).not.toContain(encodeURIComponent(proposal.title))
    const reviewId = new URL(reviewUrl).searchParams.get('mcpReview')
    expect(reviewId).toBeTruthy()
    if (!reviewId) throw new Error('Review link is missing its ID')
    await expect(
      getEstimateReview(db, store, { reviewId, companyId: session.companyId }, 'jwt'),
    ).resolves.toEqual(proposal)
  })

  it('rejects cross-user, cross-company, revoked and expired reviews', async () => {
    vi.useFakeTimers()
    const { db, store, asUser } = fixture()
    const url = new URL((await stageEstimateReview(db, store, session, proposal)).reviewUrl)
    const reviewId = url.searchParams.get('mcpReview')
    if (!reviewId) throw new Error('Review link is missing its ID')
    const original = { reviewId, companyId: session.companyId }
    asUser(otherId)
    await expect(getEstimateReview(db, store, original, 'jwt')).resolves.toBeNull()
    asUser(session.userId)
    await expect(
      getEstimateReview(db, store, { reviewId, companyId: otherId }, 'jwt'),
    ).resolves.toBeNull()
    vi.mocked(pilotCompanyAccess).mockResolvedValueOnce(false)
    await expect(getEstimateReview(db, store, original, 'jwt')).resolves.toBeNull()
    vi.advanceTimersByTime(900_001)
    await expect(getEstimateReview(db, store, original, 'jwt')).resolves.toBeNull()
  })
})
