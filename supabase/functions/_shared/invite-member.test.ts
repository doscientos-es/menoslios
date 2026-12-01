import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }))
vi.mock('npm:@supabase/supabase-js@2', () => ({ createClient }))

const tenantId = '00000000-0000-4000-8000-000000000001'
const workerId = '00000000-0000-4000-8000-000000000002'
const inviterId = '00000000-0000-4000-8000-000000000003'
const base = { tenantId, email: 'worker@example.test', role: 'user', fullName: 'Prueba' }

describe('invite-member', () => {
  const invite = vi.fn()
  const insert = vi.fn()
  const rpc = vi.fn()
  const getUser = vi.fn()
  let handler: (request: Request) => Promise<Response>

  function selectResult(result: object) {
    const query = Object.assign(Promise.resolve(result), {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => result,
      insert,
    })
    return query
  }

  beforeEach(async () => {
    vi.resetModules()
    vi.resetAllMocks()
    vi.stubGlobal('Deno', {
      env: {
        get: (name: string) =>
          ({
            APP_URL: 'https://app.example.test',
            SUPABASE_URL: 'https://database.example.test',
            SUPABASE_ANON_KEY: 'test-anon',
            SUPABASE_SERVICE_ROLE_KEY: 'test-service',
          })[name],
      },
      serve: (callback: typeof handler) => {
        handler = callback
      },
    })
    getUser.mockResolvedValue({ data: { user: { id: inviterId } } })
    invite.mockResolvedValue({ data: { user: { id: workerId } } })
    insert.mockResolvedValue({ error: null })
    rpc.mockImplementation(async (name: string) =>
      name === 'tenant_can_write' ? { data: true } : { error: null },
    )
    createClient.mockImplementation((_url, key) =>
      key === 'test-anon'
        ? { auth: { getUser } }
        : {
            auth: { admin: { inviteUserByEmail: invite } },
            from: (table: string) =>
              table === 'tenants'
                ? selectResult({ data: { plan: 'standard', billing_seats: 5 } })
                : table === 'profiles'
                  ? selectResult({ data: { id: workerId } })
                  : selectResult({ data: { role: 'admin' }, count: 1 }),
            rpc,
          },
    )
    await import('../invite-member/index.ts')
  })

  afterEach(() => vi.unstubAllGlobals())

  function submit(body: object) {
    return handler(
      new Request('https://database.example.test/invite-member', {
        method: 'POST',
        headers: { authorization: 'Bearer fixtures-only', origin: 'https://app.example.test' },
        body: JSON.stringify(body),
      }),
    )
  }

  it('creates the membership and the DNI/phone through the atomic RPC, never in the auth metadata', async () => {
    const response = await submit({ ...base, dni: ' 12345678Z ', phone: ' 600 000 000 ' })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'invited' })
    expect(invite).toHaveBeenCalledWith(
      base.email,
      expect.objectContaining({ data: { full_name: 'Prueba' } }),
    )
    expect(rpc).toHaveBeenCalledWith('register_invited_worker', {
      p_tenant_id: tenantId,
      p_worker_id: workerId,
      p_inviter_id: inviterId,
      p_role: 'user',
      p_dni: '12345678Z',
      p_phone: '600 000 000',
    })
    expect(insert).not.toHaveBeenCalled()
  })

  it('opens the saved DNI to the company admin, not the worker or another company', async () => {
    const db = new PGlite()
    try {
      await db.exec(`
        create role anon;
        create role authenticated;
        create role service_role;
        create schema auth;
        create function auth.uid() returns uuid language sql stable as $$
          select nullif(current_setting('test.uid', true),'')::uuid
        $$;
        create type public.app_role as enum('owner','admin','user');
        create table public.tenants(id uuid primary key);
        create table public.profiles(id uuid primary key);
        create table public.memberships(
          tenant_id uuid, user_id uuid, role public.app_role, invited_by uuid,
          primary key(tenant_id,user_id)
        );
        create function public.tenant_can_write(uuid) returns boolean language sql as $$ select true $$;
        create function public.has_role(uuid,public.app_role[]) returns boolean
        language sql stable security definer as $$
          select exists(select 1 from public.memberships
            where tenant_id=$1 and user_id=auth.uid() and role=any($2))
        $$;
      `)
      await db.exec(
        await readFile(
          new URL('../../migrations/20261115212018_worker_personal_data.sql', import.meta.url),
          'utf8',
        ),
      )
      const otherTenant = '00000000-0000-4000-8000-000000000004'
      const otherAdmin = '00000000-0000-4000-8000-000000000005'
      await db.query('insert into public.tenants values ($1),($2)', [tenantId, otherTenant])
      await db.query('insert into public.profiles values ($1),($2),($3)', [
        inviterId,
        workerId,
        otherAdmin,
      ])
      await db.query(
        `insert into public.memberships values ($1,$2,'admin',null),($3,$4,'admin',null)`,
        [tenantId, inviterId, otherTenant, otherAdmin],
      )
      const as = (uid: string) => db.query("select set_config('test.uid',$1,false)", [uid])
      const read = () =>
        db.query(
          'select dni,phone from public.worker_personal_data where tenant_id=$1 and worker_id=$2',
          [tenantId, workerId],
        )
      rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
        if (name === 'tenant_can_write') return { data: true }
        if (name === 'plan_member_limit') return { data: 5 }
        await db.exec('set role service_role')
        try {
          await db.query('select public.register_invited_worker($1,$2,$3,$4,$5,$6)', [
            args.p_tenant_id,
            args.p_worker_id,
            args.p_inviter_id,
            args.p_role,
            args.p_dni,
            args.p_phone,
          ])
          return { error: null }
        } finally {
          await db.exec('reset role')
        }
      })

      expect((await submit({ ...base, dni: ' 12345678Z ', phone: ' 600 000 000 ' })).status).toBe(
        200,
      )
      await db.exec('set role authenticated')
      await as(inviterId)
      expect((await read()).rows).toEqual([{ dni: '12345678Z', phone: '600 000 000' }])
      await as(workerId)
      expect((await read()).rows).toHaveLength(0)
      await as(otherAdmin)
      expect((await read()).rows).toHaveLength(0)
    } finally {
      await db.close()
    }
  }, 15_000)

  it('also saves the personal data when reusing an existing account in another company', async () => {
    invite.mockResolvedValue({ data: { user: null }, error: { code: 'user_exists' } })
    const response = await submit({ ...base, dni: '12345678Z' })
    expect(await response.json()).toEqual({ status: 'added' })
    expect(rpc).toHaveBeenCalledWith(
      'register_invited_worker',
      expect.objectContaining({ p_worker_id: workerId, p_dni: '12345678Z', p_phone: '' }),
    )
    expect(insert).not.toHaveBeenCalled()
  })

  it('keeps Excel/CSV invitations working without adding a personal-data record', async () => {
    const response = await submit(base)
    expect(response.status).toBe(200)
    expect(insert).toHaveBeenCalledWith({
      tenant_id: tenantId,
      user_id: workerId,
      role: 'user',
      invited_by: inviterId,
    })
    expect(rpc.mock.calls.map(([name]) => name)).not.toContain('register_invited_worker')
  })

  it.each([{ dni: ' ' }, { dni: [-1] }, { phone: '600 000 000' }, { dni: 'x'.repeat(41) }])(
    'rejects malformed personal data before sending an invitation (%j)',
    async (data) => {
      const response = await submit({ ...base, ...data })
      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ error: 'worker_data_invalid' })
      expect(invite).not.toHaveBeenCalled()
      expect(rpc).not.toHaveBeenCalled()
    },
  )

  it.each([
    ['23505', 409, 'member_exists'],
    ['P0403', 409, 'plan_limit'],
    ['42501', 403, 'No tienes permiso para invitar'],
    ['XX000', 500, 'No se pudo añadir a la persona al equipo'],
  ])(
    'does not silently succeed or fall back on an atomic write error (%s)',
    async (code, status, message) => {
      rpc.mockImplementation(async (name: string) =>
        name === 'tenant_can_write' ? { data: true } : { error: { code } },
      )
      const response = await submit({ ...base, dni: '12345678Z' })
      expect(response.status).toBe(status)
      expect(await response.json()).toEqual({ error: message })
      expect(insert).not.toHaveBeenCalled()
    },
  )
})
