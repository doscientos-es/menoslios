import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  changeMemberRole,
  inviteMember,
  loadTeamMembershipEmails,
  pendingTeamActivationsQuery,
  revokePendingInvitation,
  removeMember,
  teamQuery,
} from './team-actions'

const { invoke, from, update, remove, eq, rpc } = vi.hoisted(() => ({
  invoke: vi.fn(),
  from: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  eq: vi.fn(),
  rpc: vi.fn(),
}))
vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({ functions: { invoke }, from, rpc }),
}))

const input = {
  tenantId: 'tenant',
  email: 'ana@example.com',
  role: 'user' as const,
  fullName: 'Ana',
  dni: '12345678Z',
  phone: '',
}

it('includes legacy technicians when loading the team', async () => {
  const range = vi
    .fn()
    .mockResolvedValueOnce({
      data: [
        {
          user_id: 'worker',
          role: 'technician',
          profiles: { email: 'a@example.test', full_name: 'Ana' },
        },
        {
          user_id: 'other',
          role: 'unknown',
          profiles: { email: 'b@example.test', full_name: 'Bea' },
        },
      ],
      error: null,
    })
    .mockResolvedValue({ data: [], error: null })
  const order = vi.fn().mockReturnThis()
  from.mockReturnValue({ select: () => ({ eq: () => ({ order, range }) }) })
  const queryFn = teamQuery('tenant').queryFn
  if (typeof queryFn !== 'function') throw new Error('Missing team query function')
  expect(await queryFn({} as never)).toEqual([
    {
      userId: 'worker',
      email: 'a@example.test',
      fullName: 'Ana',
      role: 'user',
      calendarColor: null,
    },
  ])
})

it('loads all 1000 team members with stable ordering even when the API caps pages at 250', async () => {
  const members = Array.from({ length: 1_000 }, (_, i) => ({
    user_id: String(i),
    role: 'user',
    profiles: { email: `person-${i}@example.test`, full_name: `Person ${i}` },
  }))
  const range = vi.fn((start: number) =>
    Promise.resolve({ data: members.slice(start, start + 250), error: null }),
  )
  const order = vi.fn().mockReturnThis()
  const tenant = vi.fn(() => ({ order, range }))
  from.mockReturnValue({ select: () => ({ eq: tenant }) })
  const queryFn = teamQuery('tenant').queryFn
  if (typeof queryFn !== 'function') throw new Error('Missing team query function')
  const result = await queryFn({} as never)
  expect(result).toHaveLength(1_000)
  expect(result.at(-1)?.userId).toBe('999')
  expect(tenant).toHaveBeenCalledWith('tenant_id', 'tenant')
  expect(order.mock.calls.slice(0, 2)).toEqual([['created_at', { ascending: true }], ['user_id']])
  expect(range.mock.calls.map(([offset]) => offset)).toEqual([0, 250, 500, 750, 1000])
})

it('loads pending activations only for the selected company and reports errors', async () => {
  const queryFn = pendingTeamActivationsQuery('tenant').queryFn
  if (typeof queryFn !== 'function') throw new Error('Missing pending activations query')
  const range = vi
    .fn()
    .mockResolvedValueOnce({ data: [{ user_id: 'ana' }], error: null })
    .mockResolvedValueOnce({ data: [], error: null })
  const order = vi.fn(() => ({ range }))
  rpc.mockReturnValue({ order })
  expect(await queryFn({} as never)).toEqual(['ana'])
  expect(rpc).toHaveBeenCalledWith('pending_team_activations', { p_tenant_id: 'tenant' })
  expect(order).toHaveBeenCalledWith('user_id')
  range.mockResolvedValueOnce({ data: null, error: { message: 'denied' } })
  await expect(queryFn({} as never)).rejects.toThrow(
    'No se pudieron cargar las invitaciones pendientes.',
  )
})

it('checks membership emails with tenant scope and fails closed on a missing profile', async () => {
  const range = vi
    .fn()
    .mockResolvedValueOnce({
      data: [{ profiles: [{ email: 'worker@example.test' }] }],
      error: null,
    })
    .mockResolvedValueOnce({ data: [{ profiles: null }], error: null })
  const order = vi.fn(() => ({ range }))
  const forTenant = vi.fn(() => ({ order }))
  const select = vi.fn(() => ({ eq: forTenant }))
  from.mockReturnValue({ select })

  await expect(loadTeamMembershipEmails('tenant')).resolves.toEqual(['worker@example.test'])
  expect(select).toHaveBeenCalledWith('profiles(email)')
  expect(forTenant).toHaveBeenCalledWith('tenant_id', 'tenant')
  expect(order).toHaveBeenCalledWith('user_id')
  expect(range).toHaveBeenCalledWith(0, 499)
  await expect(loadTeamMembershipEmails('tenant')).rejects.toThrow(
    'No se pudieron comprobar todos los correos del equipo.',
  )
})

describe('inviteMember', () => {
  beforeEach(() => invoke.mockReset())

  it('sends the user role and reports a successful invitation', async () => {
    invoke.mockResolvedValue({ data: { status: 'invited' }, error: null })
    expect(await inviteMember(input)).toEqual({ ok: true, status: 'invited' })
    expect(invoke).toHaveBeenCalledWith('invite-member', { body: input })
  })

  it('invites from the import without a DNI', async () => {
    invoke.mockResolvedValue({ data: { status: 'invited' }, error: null })
    const { dni: _dni, phone: _phone, ...withoutPersonalData } = input
    expect(await inviteMember(withoutPersonalData)).toEqual({ ok: true, status: 'invited' })
    expect(invoke).toHaveBeenCalledWith('invite-member', { body: withoutPersonalData })
  })

  it.each([
    { email: 'ana@empresa.c' },
    { dni: '' },
    { dni: 'ID/123' },
    { dni: 'DE-123 456', phone: '600-ABC-456' },
    { dni: 'DE-123 456', phone: '1'.repeat(33) },
  ])('rejects malformed contact data before inviting: %j', async (override) => {
    const result = await inviteMember({ ...input, ...override })
    expect(result.ok).toBe(false)
    expect(invoke).not.toHaveBeenCalled()
  })

  it.each([
    [400, 'Revisa el correo y el rol de la persona.'],
    [401, 'Tu sesión ha caducado. Inicia sesión de nuevo.'],
    [403, 'No tienes permiso para invitar a esta persona.'],
  ])('explains HTTP %i', async (status, message) => {
    invoke.mockResolvedValue({ data: null, error: { context: new Response(null, { status }) } })
    expect(await inviteMember(input)).toEqual({ ok: false, message })
  })

  it('explains a failed invitation email', async () => {
    invoke.mockResolvedValue({
      data: null,
      error: { context: Response.json({ error: 'x' }, { status: 502 }) },
    })
    expect(await inviteMember(input)).toEqual({
      ok: false,
      message: 'No se pudo enviar el correo de invitación. Revisa que la dirección exista.',
    })
  })

  it('explains a connection or CORS failure without claiming nothing was sent', async () => {
    invoke.mockResolvedValue({
      data: null,
      error: { name: 'FunctionsFetchError', context: new TypeError('Failed to fetch') },
    })
    const result = await inviteMember(input)
    expect(result).toEqual({
      ok: false,
      message: expect.stringContaining('No se pudo conectar con el servicio de invitaciones.'),
    })
    expect(result.ok ? '' : result.message).toContain('Comprueba el equipo antes de reintentar.')
  })

  it('explains the plan limit without exposing arbitrary server errors', async () => {
    invoke.mockResolvedValueOnce({
      data: null,
      error: { context: Response.json({ error: 'plan_limit' }, { status: 409 }) },
    })
    expect(await inviteMember(input)).toEqual({
      ok: false,
      message: 'Has alcanzado el límite de personas de tu plan.',
    })
    invoke.mockResolvedValueOnce({
      data: null,
      error: { context: Response.json({ error: 'internal details' }, { status: 409 }) },
    })
    expect(await inviteMember(input)).toEqual({
      ok: false,
      message: 'No se pudo invitar. Inténtalo de nuevo.',
    })
  })

  it.each([
    [400, 'worker_data_invalid', 'Revisa el documento identificativo y el teléfono de la persona.'],
    [409, 'member_exists', 'La persona ya pertenece al equipo. Edita sus datos en su ficha.'],
  ])('explains invitation-specific validation (%i %s)', async (status, error, message) => {
    invoke.mockResolvedValue({
      data: null,
      error: { context: Response.json({ error }, { status }) },
    })
    expect(await inviteMember(input)).toEqual({ ok: false, message })
  })

  it('does not report success when the invitation response is missing or invalid', async () => {
    for (const data of [null, {}, { status: 'unknown' }]) {
      invoke.mockResolvedValueOnce({ data, error: null })
      expect(await inviteMember(input)).toEqual({
        ok: false,
        message: 'No se pudo confirmar la invitación. Revisa el equipo antes de reintentar.',
      })
    }
  })
})

describe('revokePendingInvitation', () => {
  beforeEach(() => invoke.mockReset())

  it('revokes a pending invitation through the protected edge function', async () => {
    invoke.mockResolvedValue({ data: { status: 'revoked' }, error: null })
    expect(await revokePendingInvitation('tenant', 'member')).toEqual({ ok: true })
    expect(invoke).toHaveBeenCalledWith('revoke-member-invitation', {
      body: { tenantId: 'tenant', userId: 'member' },
    })
  })

  it.each([
    ['invitation_not_pending', 'La cuenta ya se activó. No se ha cambiado su acceso.'],
    [
      'multiple_memberships',
      'La cuenta tiene invitaciones en otra empresa; no se ha revocado ninguna.',
    ],
  ])('explains why revocation was refused (%s)', async (error, message) => {
    invoke.mockResolvedValue({
      data: null,
      error: { context: Response.json({ error }, { status: 409 }) },
    })
    expect(await revokePendingInvitation('tenant', 'member')).toEqual({ ok: false, message })
  })
})

describe('team membership changes', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    from.mockReturnValue({ update, delete: remove })
    update.mockReturnValue({ eq })
    remove.mockReturnValue({ eq })
    eq.mockReturnValueOnce({ eq })
  })

  it.each([
    ['role change', () => changeMemberRole('tenant', 'member', 'admin')],
    ['removal', () => removeMember('tenant', 'member')],
  ])('%s reports success only for one affected membership', async (_name, action) => {
    eq.mockResolvedValueOnce({ count: 1, error: null })
    expect(await action()).toEqual({ ok: true })
    expect(from).toHaveBeenCalledWith('memberships')
    expect(eq).toHaveBeenNthCalledWith(1, 'tenant_id', 'tenant')
    expect(eq).toHaveBeenNthCalledWith(2, 'user_id', 'member')
    expect(update.mock.calls[0] ?? remove.mock.calls[0]).toContainEqual({ count: 'exact' })
  })

  it.each([
    ['role change', () => changeMemberRole('tenant', 'member', 'admin')],
    ['removal', () => removeMember('tenant', 'member')],
  ])('%s reports failure when no membership was modified', async (_name, action) => {
    eq.mockResolvedValueOnce({ count: 0, error: null })
    expect(await action()).toMatchObject({ ok: false })
  })

  it('reports database errors instead of success', async () => {
    eq.mockResolvedValueOnce({ count: null, error: { message: 'denied' } })
    expect(await removeMember('tenant', 'member')).toMatchObject({ ok: false })
  })
})
