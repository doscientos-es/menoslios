import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'

const id = '11111111-1111-4111-8111-111111111111'
const tenant = '22222222-2222-4222-8222-222222222222'
const actor = '33333333-3333-4333-8333-333333333333'
const client = '44444444-4444-4444-8444-444444444444'
const revision = '2026-11-30T08:00:00Z'

it('rolls back both publication state and snapshot when the captured document differs', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table memberships(tenant_id uuid, user_id uuid, role text);
      create table clients(id uuid primary key, tenant_id uuid, email text);
      create table estimates(
        id uuid primary key, tenant_id uuid, client_id uuid, status text, updated_at timestamptz,
        clauses text
      );
      create table estimate_publications(estimate_id uuid primary key, tenant_id uuid, snapshot jsonb);
      create function capture_fixture() returns trigger language plpgsql as $$
      begin
        insert into public.estimate_publications values (
          new.id, new.tenant_id, jsonb_build_object(
            'estimate', jsonb_build_object('status', new.status, 'clauses', new.clauses)
          )
        );
        return new;
      end;
      $$;
      create trigger capture after update of status on estimates
      for each row execute function capture_fixture();
      grant select, insert, update on all tables in schema public to service_role;
      insert into memberships values ('${tenant}', '${actor}', 'admin');
      insert into clients values ('${client}', '${tenant}', 'cliente@example.test');
      insert into estimates values ('${id}', '${tenant}', '${client}', 'draft', '${revision}', 'Revisado');
    `)
    await db.exec(
      await readFile(
        new URL(
          '../supabase/migrations/20261130083405_confirmed_estimate_email_publication.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    )
    const call = 'select public.publish_confirmed_estimate_email($1, $2, $3, $4, $5, $6)'
    const input = [
      tenant,
      id,
      actor,
      revision,
      'cliente@example.test',
      JSON.stringify({ estimate: { status: 'draft', clauses: 'Revisado' } }),
    ]
    await db.exec('set role authenticated')
    await expect(db.query(call, input)).rejects.toMatchObject({ code: '42501' })
    await db.exec('reset role')
    await db.exec("update estimates set clauses = 'Cambió sin tocar el timestamp'")
    await db.exec('set role service_role')
    await expect(db.query(call, input)).rejects.toMatchObject({ code: 'P0409' })
    expect((await db.query('select status from estimates')).rows).toEqual([{ status: 'draft' }])
    expect((await db.query('select * from estimate_publications')).rows).toEqual([])
    await db.exec("update estimates set clauses = 'Revisado'")
    await db.exec("update clients set email = 'nuevo@example.test'")
    await expect(db.query(call, input)).rejects.toMatchObject({ code: 'P0409' })
    await db.exec("update clients set email = 'cliente@example.test'")
    await expect(db.query(call, input)).resolves.toBeTruthy()
    expect((await db.query('select status from estimates')).rows).toEqual([{ status: 'sent' }])
    expect((await db.query('select snapshot from estimate_publications')).rows).toEqual([
      { snapshot: { estimate: { status: 'sent', clauses: 'Revisado' } } },
    ])
  } finally {
    await db.close()
  }
}, 15_000)
