import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { fuzzySearch } from '@/shared/domain/fuzzy-search'

const id = (last: number) => `10000000-0000-4000-8000-${String(last).padStart(12, '0')}`
const tenant = id(1)
const outside = id(2)
const client = id(3)
const otherClient = id(4)
const fixtures = ['Jàime  Pérez de la Peña', 'María Pérez']

describe('Lía client search migration', () => {
  const db = new PGlite()

  async function search(query: string, tenantId = tenant, recordId: string | null = null) {
    const { rows } = await db.query<{
      id: string
      name: string
      notes: string
      notes_truncated: boolean
    }>('select * from public.search_lia_clients($1, $2, $3)', [tenantId, query, recordId])
    return rows
  }

  beforeAll(async () => {
    await db.exec(`
      create role anon; create role authenticated;
      create type public.app_role as enum ('admin', 'owner', 'user');
      create table public.clients (
        id uuid primary key, tenant_id uuid not null, name text not null,
        tax_id text not null default '', email text not null default '', phone text not null default '',
        address text not null default '', billing_address text not null default '',
        notes text not null default '', archived_at timestamptz
      );
      create index clients_tenant_idx on public.clients(tenant_id);
      create function public.has_role(t uuid, permitted public.app_role[]) returns boolean
      language sql stable as $$
        select t = '${tenant}'
          and current_setting('test.role', true)::public.app_role = any(permitted);
      $$;
      alter table public.clients enable row level security;
      create policy tenant_read on public.clients for select to authenticated using (tenant_id::text = current_setting('test.visible_tenant', true));
      grant select on public.clients to authenticated;
      insert into public.clients (id, tenant_id, name, address, notes, archived_at) values
        ('${client}','${tenant}','${fixtures[0]}','Plaça de la Vila',repeat('x',550),null),
        ('${otherClient}','${tenant}','${fixtures[1]}','', '', null),
        ('${id(5)}','${outside}','Jaime Pérez Foráneo','','',null),
        ('${id(6)}','${tenant}','Jaime Pérez Archivado','','',now());
    `)
    await db.exec(
      await readFile(
        new URL(
          '../../../../supabase/migrations/20261130172123_lia_client_search.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    )
    await db.exec(
      `set role authenticated; set test.role = 'admin'; set test.visible_tenant = '${tenant}'`,
    )
  })

  afterAll(async () => {
    await db.close()
  })

  it.each([
    'JAIME   PEREZ',
    '  jai\tpeña  ',
    'Jaime Pérez de la Pena',
    'PENA PER',
    'Pérez',
    'JÀIME',
    'placa vila',
  ])('matches the same accent/spacing/prefix results as the Clients list for %s', async (query) => {
    const hits = await search(query)
    expect(hits.map(({ name }) => name)).toEqual(
      fixtures.filter((name, index) =>
        fuzzySearch(query, name, index === 0 ? 'Plaça de la Vila' : ''),
      ),
    )
  })

  it('keeps ambiguous and exact ID lookups distinct; does not guess typos or accept wildcard-only input', async () => {
    expect((await search('PEREZ')).map(({ id }) => id)).toEqual([client, otherClient])
    expect(await search('Jaine')).toEqual([])
    expect(await search('%_')).toEqual([])
    expect((await search('', tenant, otherClient)).map(({ id }) => id)).toEqual([otherClient])
    expect(await search('', outside, id(5))).toEqual([])
    expect((await search('Jaime'))[0]).toMatchObject({
      notes: 'x'.repeat(500),
      notes_truncated: true,
    })
  })

  it('does not broaden tenant access or expose search to a worker or anonymous caller', async () => {
    expect(await search('Jaime', outside)).toEqual([])
    await db.exec(`set test.visible_tenant = '${outside}'`)
    expect(await search('Jaime')).toEqual([]) // Admin authorization alone does not bypass RLS.
    await db.exec(`set test.visible_tenant = '${tenant}'; set test.role = 'owner'`)
    expect(await search('Jaime')).toMatchObject([{ id: client }])
    await db.exec("set test.role = 'user'")
    expect(await search('Jaime')).toEqual([])
    await db.exec('reset role; set role anon')
    await expect(search('Jaime')).rejects.toThrow('permission denied')
    await db.exec("reset role; set role authenticated; set test.role = 'admin'")
  })
})
