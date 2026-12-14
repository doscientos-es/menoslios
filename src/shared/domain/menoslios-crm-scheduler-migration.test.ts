import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

describe('CRM-only scheduler configuration', () => {
  const db = new PGlite()
  const url = 'https://abcdefghijklmnopqrst.supabase.co'
  const dedicated = 'ab'.repeat(32)
  const legacy = 'cd'.repeat(32)

  beforeAll(async () => {
    // Capture pg_net dispatches locally; no real outbound HTTP or Vault credentials.
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema app_private;
      create schema vault;
      create schema net;
      create table app_private.menoslios_crm_outbox (delivered_at timestamptz, due_at timestamptz not null, lease_until timestamptz);
      create table vault.decrypted_secrets (name text not null, decrypted_secret text not null);
      create table net.calls (url text, headers jsonb, body jsonb, timeout_ms integer);
      create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer)
        returns bigint language sql as $$
          insert into net.calls values ($1,$2,$3,$4) returning 1::bigint;
        $$;
      create function app_private.dispatch_menoslios_crm_events() returns void language plpgsql as $$
      begin
        return;
      end;
      $$;
    `)
    await db.exec(
      await readFile(
        new URL(
          '../../../supabase/migrations/20261213222023_menoslios_crm_scheduler_secrets.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    )
  })

  afterAll(async () => db.close())

  beforeEach(async () => {
    await db.exec(`
      truncate app_private.menoslios_crm_outbox, vault.decrypted_secrets, net.calls;
      insert into app_private.menoslios_crm_outbox (due_at) values (now() - interval '1 minute');
    `)
  })

  function credential(name: string, value: string) {
    return db.query('insert into vault.decrypted_secrets values ($1,$2)', [name, value])
  }

  async function dispatch() {
    await db.query('select app_private.dispatch_menoslios_crm_events()')
    return (await db.query('select url,headers,body,timeout_ms from net.calls')).rows
  }

  it('never sends with only shared keys or incomplete CRM configuration', async () => {
    await credential('abaco_project_url', url)
    await credential('cron_secret', legacy)
    expect(await dispatch()).toEqual([])
    await credential('menoslios_crm_project_url', url)
    expect(await dispatch()).toEqual([])
  })

  it('rejects invalid URLs, malformed credentials and ambiguous Vault names', async () => {
    await credential('menoslios_crm_project_url', url + '/untrusted-path')
    await credential('menoslios_crm_cron_secret', dedicated)
    expect(await dispatch()).toEqual([])
    await db.query(
      "update vault.decrypted_secrets set decrypted_secret = $1 where name like '%url'",
      [url],
    )
    await credential('menoslios_crm_project_url', url)
    expect(await dispatch()).toEqual([])
    await db.exec("delete from vault.decrypted_secrets where name like '%url'")
    await credential('menoslios_crm_project_url', url)
    await db.query(
      "update vault.decrypted_secrets set decrypted_secret = $1 where name like '%cron_secret'",
      [dedicated + '\n'],
    )
    expect(await dispatch()).toEqual([])
  })

  it('only dispatches eligible work to the configured project with the dedicated token', async () => {
    await credential('menoslios_crm_project_url', url + '/')
    await credential('menoslios_crm_cron_secret', dedicated)
    await credential('cron_secret', legacy)
    await db.exec(
      "update app_private.menoslios_crm_outbox set lease_until=now()+interval '1 minute'",
    )
    expect(await dispatch()).toEqual([])
    await db.exec('update app_private.menoslios_crm_outbox set lease_until=null')
    expect(await dispatch()).toEqual([
      {
        url: url + '/functions/v1/menoslios-crm',
        headers: { 'Content-Type': 'application/json', 'x-cron-secret': dedicated },
        body: {},
        timeout_ms: 35000,
      },
    ])
    expect(
      (
        await db.query(
          "select has_function_privilege('authenticated','app_private.dispatch_menoslios_crm_events()','execute') as execution_allowed",
        )
      ).rows,
    ).toEqual([{ execution_allowed: false }])
  })
})
