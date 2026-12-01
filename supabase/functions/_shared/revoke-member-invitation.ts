export type PendingInvitationAccount = {
  invited_at: string | null
  email_confirmed_at: string | null
  last_sign_in_at: string | null
}

export type RevokeInvitationDependencies = {
  authenticate: () => Promise<string | null>
  membershipRole: (tenantId: string, userId: string) => Promise<string | null>
  hasMembership: (tenantId: string, userId: string) => Promise<boolean>
  membershipCount: (userId: string) => Promise<number>
  getAccount: (userId: string) => Promise<PendingInvitationAccount | null>
  deleteAccount: (userId: string) => Promise<boolean>
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function reply(status: number, body: Record<string, string>, headers: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json' },
  })
}

export async function handleRevokeMemberInvitation(
  request: Request,
  dependencies: RevokeInvitationDependencies,
  corsHeaders: Record<string, string>,
) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' }, corsHeaders)

  const input: unknown = await request.json().catch(() => null)
  if (
    !input ||
    typeof input !== 'object' ||
    !('tenantId' in input) ||
    !('userId' in input) ||
    typeof input.tenantId !== 'string' ||
    typeof input.userId !== 'string' ||
    !uuidPattern.test(input.tenantId) ||
    !uuidPattern.test(input.userId)
  ) {
    return reply(400, { error: 'invalid_input' }, corsHeaders)
  }

  try {
    const actorId = await dependencies.authenticate()
    if (!actorId) return reply(401, { error: 'unauthenticated' }, corsHeaders)

    const role = await dependencies.membershipRole(input.tenantId, actorId)
    if (role !== 'admin') return reply(403, { error: 'forbidden' }, corsHeaders)

    if (!(await dependencies.hasMembership(input.tenantId, input.userId)))
      return reply(404, { error: 'invitation_not_found' }, corsHeaders)

    const account = await dependencies.getAccount(input.userId)
    if (!account || !account.invited_at || account.email_confirmed_at || account.last_sign_in_at) {
      return reply(409, { error: 'invitation_not_pending' }, corsHeaders)
    }

    // Auth accounts are global. Refuse to invalidate another company's invitation.
    if ((await dependencies.membershipCount(input.userId)) !== 1)
      return reply(409, { error: 'multiple_memberships' }, corsHeaders)

    // Re-read after the membership check so a just-accepted invite is not deleted.
    const latestAccount = await dependencies.getAccount(input.userId)
    if (
      !latestAccount ||
      !latestAccount.invited_at ||
      latestAccount.email_confirmed_at ||
      latestAccount.last_sign_in_at
    ) {
      return reply(409, { error: 'invitation_not_pending' }, corsHeaders)
    }

    if (!(await dependencies.deleteAccount(input.userId)))
      return reply(500, { error: 'revoke_failed' }, corsHeaders)

    return reply(200, { status: 'revoked' }, corsHeaders)
  } catch {
    return reply(500, { error: 'revoke_failed' }, corsHeaders)
  }
}
