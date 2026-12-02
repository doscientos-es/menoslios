import { createClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'

import { matchWorkCenter, workReviewInputSchema } from '../../src/shared/domain/mcp-work-review'
import { readStoredWorkReview, stageWorkReview } from './work-review'

const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const grant = { userId: id(1), companyId: id(2), scopes: ['work:draft'] as const }
const proposal = {
  clientId: id(3),
  title: 'Reparar montacargas',
  kind: 'repair' as const,
  summary: 'Comprobar el final de carrera.',
  centerName: 'NAVE norte',
  hints: { preferredDay: '2026-12-10', preferredTime: '11:30', assigneeName: 'Técnica de prueba' },
}

function fixture({ allowed = true, client = true } = {}) {
  const values = new Map<string, string>()
  const put = vi.fn(async (key: string, value: string) => {
    values.set(key, value)
  })
  const store = { get: async (key: string) => values.get(key) ?? null, put }
  const database = createClient('https://fixture.supabase.co', 'synthetic-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
        )
        switch (url.pathname) {
          case '/rest/v1/memberships':
            expect(url.searchParams.get('tenant_id')).toBe(`eq.${grant.companyId}`)
            expect(url.searchParams.get('user_id')).toBe(`eq.${grant.userId}`)
            return Response.json([{ role: 'owner' }])
          case '/rest/v1/rpc/ai_my_access':
            expect(init?.body).toBe(JSON.stringify({ p_tenant: grant.companyId }))
            return Response.json(allowed)
          case '/rest/v1/clients':
            expect(url.searchParams.get('tenant_id')).toBe(`eq.${grant.companyId}`)
            expect(url.searchParams.get('id')).toBe(`eq.${proposal.clientId}`)
            expect(url.searchParams.get('archived_at')).toBe('is.null')
            return Response.json(
              client ? [{ id: proposal.clientId, name: 'Cliente ficticio' }] : [],
            )
          case '/rest/v1/service_locations':
            expect(url.searchParams.get('tenant_id')).toBe(`eq.${grant.companyId}`)
            expect(url.searchParams.get('client_id')).toBe(`eq.${proposal.clientId}`)
            return Response.json([
              { id: id(4), name: 'Nave Norte' },
              { id: id(5), name: 'Nave Sur' },
            ])
          default:
            throw new Error('Review staging must not create or schedule work')
        }
      },
    },
  })
  return { database, store, put }
}

describe('WhatsApp work proposals', () => {
  it('only stages an opaque review with resolved company records and scoped expiry', async () => {
    const { database, store, put } = fixture()
    const { reviewUrl } = await stageWorkReview(database, store, grant, proposal)
    const url = new URL(reviewUrl)
    expect(url.origin + url.pathname).toBe('https://app.menoslios.com/trabajos')
    expect([...url.searchParams.keys()]).toEqual(['mcpReview'])
    const reviewId = url.searchParams.get('mcpReview')
    if (!reviewId) throw new Error('Review link is missing its id')
    expect(await readStoredWorkReview(store, grant, reviewId)).toEqual({
      ...proposal,
      clientName: 'Cliente ficticio',
      locationId: id(4),
    })
    expect(put).toHaveBeenCalledWith(expect.any(String), expect.any(String), { expirationTtl: 900 })
    expect(await readStoredWorkReview(store, { ...grant, userId: id(6) }, reviewId)).toBeNull()
    expect(await readStoredWorkReview(store, { ...grant, companyId: id(7) }, reviewId)).toBeNull()
    expect(await readStoredWorkReview(store, grant, reviewId, Date.now() + 910_000)).toBeNull()
  })

  it('rejects clients outside the chosen organization and revoked access without staging', async () => {
    const revoked = fixture({ allowed: false })
    await expect(stageWorkReview(revoked.database, revoked.store, grant, proposal)).rejects.toThrow(
      'Review access denied',
    )
    expect(revoked.put).not.toHaveBeenCalled()
    const mismatched = fixture({ client: false })
    await expect(
      stageWorkReview(mismatched.database, mismatched.store, grant, proposal),
    ).rejects.toThrow('Client unavailable')
    expect(mismatched.put).not.toHaveBeenCalled()
  })

  it('does not guess at ambiguous centers or accept extra data or a time without a date', () => {
    const centers = [
      { id: id(4), name: 'Nave Norte' },
      { id: id(5), name: 'Navé Norte' },
    ]
    expect(matchWorkCenter(centers, 'NAVE norte')).toBeNull()
    expect(matchWorkCenter(centers, 'Another center')).toBeNull()
    expect(
      workReviewInputSchema.safeParse({ ...proposal, whatsappTranscript: 'raw chat' }).success,
    ).toBe(false)
    expect(
      workReviewInputSchema.safeParse({ ...proposal, hints: { preferredTime: '11:30' } }).success,
    ).toBe(false)
  })
})
