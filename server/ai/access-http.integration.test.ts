import { EventEmitter } from 'node:events'
import { readFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'

import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { createChatHandler } from './chat-http'
import { createAiHandler } from './http'

describe('AI HTTP authorization with database reservations', () => {
  const db = new PGlite()
  const tenant = '00000000-0000-4000-8000-000000000001'
  const otherTenant = '00000000-0000-4000-8000-000000000002'
  const admin = '00000000-0000-4000-8000-000000000003'
  const worker = '00000000-0000-4000-8000-000000000004'
  const generate = vi.fn(async () => ({ message: 'Propuesta', lines: [] }))
  const transcribeDictation = vi.fn(async () => 'Cambia el filtro.')
  const origin = 'https://app.example'
  const authenticate = async (token: string) =>
    ({ admin, worker })[token as 'admin' | 'worker'] ?? null
  const reserve = async (tenantId: string, userId: string, task: 'estimate' | 'receipt') => {
    const result = await db.query<{ result: 'allowed' | 'forbidden' | 'limit' }>(
      'select public.reserve_ai_request($1,$2,$3) as result',
      [tenantId, userId, task],
    )
    const reservation = result.rows[0]?.result
    if (!reservation) throw new Error('Reservation unavailable')
    return reservation
  }
  const handler = createAiHandler({ origin, authenticate, reserve, generate })
  const dictationHandler = createChatHandler({
    origin,
    authenticate,
    reserve: (tenantId, userId) => reserve(tenantId, userId, 'estimate'),
    transcribeDictation,
    stream: async () => {
      throw new Error('Dictation must never start the chat model')
    },
  })
  function invokeDictation(token: string, tenantId = tenant) {
    // One PCM sample in the shared mono, 16-bit, 16 kHz WAV format.
    const wav = Buffer.from(
      '524946462600000057415645666d74201000000001000100803e0000007d00000200100064617461020000000000',
      'hex',
    )
    return requestHandler(dictationHandler, token, {
      mode: 'dictation',
      tenantId,
      audio: `data:audio/wav;base64,${wav.toString('base64')}`,
    })
  }
  const invoke = async (
    token: string,
    tenantId = tenant,
    task: 'estimate' | 'receipt' = 'estimate',
  ) => {
    const input =
      task === 'estimate'
        ? { task, messages: [{ role: 'user', text: 'Pintar una habitación' }] }
        : { task, document: { mimeType: 'application/pdf', data: 'JVBERi0=' } }
    return requestHandler(handler, token, { tenantId, request: input })
  }
  async function requestHandler(
    run: (request: IncomingMessage, response: ServerResponse) => Promise<unknown>,
    token: string,
    payload: unknown,
  ) {
    const body = JSON.stringify(payload)
    const request = Object.assign(Readable.from([body]), {
      method: 'POST',
      headers: { origin: 'https://app.example', authorization: `Bearer ${token}` },
    }) as IncomingMessage
    let text = ''
    const response = Object.assign(new EventEmitter(), {
      statusCode: 200,
      setHeader() {},
      end(value: string) {
        text = value
      },
    })
    await run(request, response as unknown as ServerResponse)
    return { status: response.statusCode, body: JSON.parse(text) as unknown }
  }

  beforeAll(async () => {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema app_private; create schema auth;
      create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
      create table public.tenants (id uuid primary key, can_write boolean not null);
      create table public.memberships (tenant_id uuid, user_id uuid, role text,
        primary key (tenant_id, user_id));
      create function public.tenant_can_write(p_tenant uuid) returns boolean language sql as $$
        select coalesce((select can_write from public.tenants where id=p_tenant), false) $$;
    `)
    await db.exec(
      await readFile(
        new URL(
          '../../supabase/migrations/20261123221018_ai_access_reservations.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    )
    await db.query('insert into public.tenants values ($1,true),($2,true)', [tenant, otherTenant])
    await db.query('insert into public.memberships values ($1,$2,$3),($1,$4,$5)', [
      tenant,
      admin,
      'admin',
      worker,
      'user',
    ])
  }, 30000)
  beforeEach(async () => {
    generate.mockClear()
    transcribeDictation.mockClear()
    await db.exec('truncate app_private.ai_assignments, app_private.ai_monthly_usage')
  })
  afterAll(async () => db.close())

  it('only invokes the model for a paid assignment and the matching tenant', async () => {
    expect((await invoke('admin')).status).toBe(403)
    await db.query(
      "insert into app_private.ai_assignments values ($1,$2,true,now()+interval '1 day')",
      [tenant, admin],
    )
    expect((await invoke('admin', otherTenant)).status).toBe(403)
    expect((await invoke('admin', tenant, 'receipt')).status).toBe(200)
    expect((await invoke('admin')).status).toBe(200)
    expect(generate).toHaveBeenCalledTimes(2)
    const usage = await db.query<{ requests: number }>(
      'select requests from app_private.ai_monthly_usage',
    )
    expect(usage.rows).toEqual([{ requests: 2 }])
  })

  it('enforces membership permissions even for an assigned user', async () => {
    await db.query(
      "insert into app_private.ai_assignments values ($1,$2,true,now()+interval '1 day')",
      [tenant, worker],
    )
    expect((await invoke('worker')).status).toBe(403)
    expect((await invoke('worker', tenant, 'receipt')).status).toBe(403)
    expect(generate).not.toHaveBeenCalled()
    expect((await db.query('select * from app_private.ai_monthly_usage')).rows).toHaveLength(0)
  })

  it('enforces the shared monthly cap before calling the provider', async () => {
    await db.query(
      "insert into app_private.ai_assignments values ($1,$2,true,now()+interval '1 day')",
      [tenant, admin],
    )
    await db.query(
      "insert into app_private.ai_monthly_usage values ($1,$2,date_trunc('month',now() at time zone 'Europe/Madrid')::date,199)",
      [tenant, admin],
    )
    expect((await invoke('admin')).status).toBe(200)
    expect((await invoke('admin', tenant, 'receipt')).status).toBe(429)
    expect(generate).toHaveBeenCalledTimes(1)
  })
  it('uses the chat gate for transcription: correct tenant, role, paid assignment and quota', async () => {
    expect((await invokeDictation('admin')).status).toBe(403)
    await db.query(
      "insert into app_private.ai_assignments values ($1,$2,true,now()+interval '1 day'),($1,$3,true,now()+interval '1 day')",
      [tenant, admin, worker],
    )
    expect((await invokeDictation('worker')).status).toBe(403)
    expect((await invokeDictation('admin', otherTenant)).status).toBe(403)
    expect(transcribeDictation).not.toHaveBeenCalled()
    await db.query(
      "insert into app_private.ai_monthly_usage values ($1,$2,date_trunc('month',now() at time zone 'Europe/Madrid')::date,199)",
      [tenant, admin],
    )
    expect(await invokeDictation('admin')).toEqual({
      status: 200,
      body: { text: 'Cambia el filtro.' },
    })
    expect((await invokeDictation('admin')).status).toBe(429)
    expect(transcribeDictation).toHaveBeenCalledOnce()
  })
})
