import { describe, expect, it, vi } from 'vitest'

import {
  handleRevokeMemberInvitation,
  type RevokeInvitationDependencies,
} from './revoke-member-invitation.ts'

const tenantId = '00000000-0000-4000-8000-000000000001'
const userId = '00000000-0000-4000-8000-000000000002'
const body = { tenantId, userId }
const headers = { 'Access-Control-Allow-Origin': 'https://app.example.test' }

function dependencies(overrides: Partial<RevokeInvitationDependencies> = {}) {
  return {
    authenticate: vi.fn().mockResolvedValue('00000000-0000-4000-8000-000000000003'),
    membershipRole: vi.fn().mockResolvedValue('admin'),
    hasMembership: vi.fn().mockResolvedValue(true),
    membershipCount: vi.fn().mockResolvedValue(1),
    getAccount: vi.fn().mockResolvedValue({
      invited_at: '2026-12-01T00:00:00Z',
      email_confirmed_at: null,
      last_sign_in_at: null,
    }),
    deleteAccount: vi.fn().mockResolvedValue(true),
    ...overrides,
  }
}

const post = (payload: unknown = body) =>
  new Request('https://example.test/revoke-member-invitation', {
    method: 'POST',
    body: JSON.stringify(payload),
  })

describe('revoke member invitation', () => {
  it('deletes only the unactivated account for its sole company membership', async () => {
    const deps = dependencies()
    const response = await handleRevokeMemberInvitation(post(), deps, headers)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'revoked' })
    expect(deps.membershipRole).toHaveBeenCalledWith(tenantId, expect.any(String))
    expect(deps.membershipCount).toHaveBeenCalledWith(userId)
    expect(deps.deleteAccount).toHaveBeenCalledWith(userId)
  })

  it('does not delete an account that has been activated or has signed in', async () => {
    for (const account of [
      { invited_at: '2026-12-01', email_confirmed_at: '2026-12-01', last_sign_in_at: null },
      { invited_at: '2026-12-01', email_confirmed_at: null, last_sign_in_at: '2026-12-01' },
    ]) {
      const getAccount = vi.fn().mockResolvedValue(account)
      const deps = dependencies({ getAccount })
      const response = await handleRevokeMemberInvitation(post(), deps, headers)
      expect(response.status).toBe(409)
      expect(await response.json()).toEqual({ error: 'invitation_not_pending' })
      expect(deps.deleteAccount).not.toHaveBeenCalled()
    }
  })

  it('rechecks activation after membership validation before deleting the account', async () => {
    const getAccount = vi
      .fn()
      .mockResolvedValueOnce({
        invited_at: '2026-12-01',
        email_confirmed_at: null,
        last_sign_in_at: null,
      })
      .mockResolvedValueOnce({
        invited_at: '2026-12-01',
        email_confirmed_at: '2026-12-01',
        last_sign_in_at: null,
      })
    const deps = dependencies({ getAccount })
    const response = await handleRevokeMemberInvitation(post(), deps, headers)
    expect(response.status).toBe(409)
    expect(getAccount).toHaveBeenCalledTimes(2)
    expect(deps.deleteAccount).not.toHaveBeenCalled()
  })

  it('does not invalidate a pending account shared with another company', async () => {
    const deps = dependencies({ membershipCount: vi.fn().mockResolvedValue(2) })
    const response = await handleRevokeMemberInvitation(post(), deps, headers)
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'multiple_memberships' })
    expect(deps.deleteAccount).not.toHaveBeenCalled()
  })

  it('requires an administrator and an existing tenant membership', async () => {
    const regularMember = dependencies({ membershipRole: vi.fn().mockResolvedValue('user') })
    expect((await handleRevokeMemberInvitation(post(), regularMember, headers)).status).toBe(403)
    expect(regularMember.hasMembership).not.toHaveBeenCalled()

    const missing = dependencies({ hasMembership: vi.fn().mockResolvedValue(false) })
    expect((await handleRevokeMemberInvitation(post(), missing, headers)).status).toBe(404)
    expect(missing.getAccount).not.toHaveBeenCalled()
  })

  it('validates the request and method before touching account data', async () => {
    const deps = dependencies()
    expect(
      (await handleRevokeMemberInvitation(post({ ...body, userId: 'not-a-uuid' }), deps, headers))
        .status,
    ).toBe(400)
    expect(
      (
        await handleRevokeMemberInvitation(
          new Request('https://example.test/revoke-member-invitation', { method: 'GET' }),
          deps,
          headers,
        )
      ).status,
    ).toBe(405)
    expect(deps.authenticate).not.toHaveBeenCalled()
  })
})
