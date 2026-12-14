import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, expect, it } from 'vitest'

const db = new PGlite()
const tenant = '10000000-0000-4000-8000-000000000001'
const work = '20000000-0000-4000-8000-000000000001'
const operation = '30000000-0000-4000-8000-000000000001'
const unchanged = '2026-12-01T10:00:00Z'

beforeAll(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create type public.app_role as enum ('owner','admin','editor','worker');
    create function auth.uid() returns uuid language sql
      as 'select nullif(current_setting(''fixture.actor'', true), '''')::uuid';
    create function public.has_role(uuid, public.app_role[]) returns boolean language sql
      as 'select auth.uid() is not null';
    create function public.tenant_can_write(uuid) returns boolean language sql as 'select true';
    create table public.work_orders(
      id uuid primary key, tenant_id uuid not null, title text not null,
      description text not null default '', responsible_user_id uuid, work_team_id uuid,
      planned_start_at timestamptz, planned_end_at timestamptz,
      status text not null default 'ready', updated_at timestamptz not null
    );
    create table public.work_order_events(
      operation_id uuid primary key, tenant_id uuid, work_order_id uuid, kind text,
      payload jsonb, actor_id uuid
    );
    create table public.memberships(tenant_id uuid, user_id uuid);
    create table public.work_teams(id uuid, tenant_id uuid, archived_at timestamptz);
    create table public.work_team_members(team_id uuid);
    create function public.update_work_timestamp() returns trigger language plpgsql
      as 'begin new.updated_at := now(); return new; end';
    create trigger work_timestamp before update on public.work_orders
      for each row execute function public.update_work_timestamp();
    insert into public.work_orders(id, tenant_id, title, updated_at)
      values ('${work}', '${tenant}', 'Trabajo de prueba', '${unchanged}');
    set fixture.actor = '40000000-0000-4000-8000-000000000001';
  `)
  await db.exec(
    await readFile(
      new URL(
        '../../../../supabase/migrations/20261214092000_work_order_all_day_planning.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  )
})

afterAll(() => db.close())

function plan(start: string, end: string | null, id = operation) {
  return db.query<{ version: Date }>(
    "select public.plan_work_order_v2($1,$2,$3,null,$4,$5,'Notas',$6,null,true) as version",
    [tenant, work, unchanged, start, end, id],
  )
}

it('records inclusive dates without a team, preserves the audit and replays idempotently', async () => {
  await expect(plan('2026-12-30T09:00:00Z', null)).rejects.toMatchObject({ code: '22023' })
  await db.exec("set fixture.actor = ''")
  await expect(plan('2026-12-30T00:00:00Z', null)).rejects.toMatchObject({ code: '42501' })
  await db.exec("set fixture.actor = '40000000-0000-4000-8000-000000000001'")
  const first = await plan('2026-12-30T00:00:00Z', '2027-01-02T00:00:00Z')
  const retry = await plan('2026-12-30T00:00:00Z', '2027-01-02T00:00:00Z')
  expect(retry.rows).toEqual(first.rows)
  await expect(plan('2026-12-30T00:00:00Z', '2027-01-03T00:00:00Z')).rejects.toMatchObject({
    code: '23505',
  })
  const version = first.rows[0]?.version
  const legacySql = `select public.plan_work_order($1,$2,$3,null,$4,$5,'Notas antiguas',$6,null)
    as version`
  const finish = '2027-01-02T00:00:00Z'
  const legacyOperation = '30000000-0000-4000-8000-000000000002'
  const legacyParams = [tenant, work, version, '2026-12-30T00:00:00Z', finish, legacyOperation]
  await expect(db.query(legacySql, legacyParams)).rejects.toMatchObject({ code: 'P0409' })
  const { rows } = await db.query(
    `select w.planned_all_day, w.work_team_id, e.payload->'after'->'planned_all_day' as audited
      from public.work_orders w join public.work_order_events e on e.work_order_id = w.id`,
  )
  expect(rows).toEqual([{ planned_all_day: true, work_team_id: null, audited: true }])
  const conversion = await db.query<{ version: Date }>(
    `select public.plan_work_order_v2($1,$2,$3,null,$4,null,'Con horario',$5,null,false) as version`,
    [tenant, work, version, '2026-12-30T09:00:00Z', '30000000-0000-4000-8000-000000000003'],
  )
  const timedVersion = conversion.rows[0]?.version
  const timedParams = [tenant, work, timedVersion, '2026-12-30T09:00:00Z', null, legacyOperation]
  const legacy = await db.query(legacySql, timedParams)
  expect((await db.query(legacySql, timedParams)).rows).toEqual(legacy.rows)
  const timed = await db.query('select planned_all_day from public.work_orders')
  expect(timed.rows).toEqual([{ planned_all_day: false }])
})
