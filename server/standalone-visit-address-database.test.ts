import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, expect, it } from 'vitest'

const id = (number: number) => `81000000-0000-4000-8000-${String(number).padStart(12, '0')}`
const tenant = id(1)
const otherTenant = id(2)
const client = id(3)
const noAddressClient = id(4)
const foreignClient = id(5)
const location = id(6)
const office = id(7)
const assigned = id(8)
const unassigned = id(9)
const date = '2027-01-15'
const db = new PGlite()
const identity = (value: string) =>
  db.query("select set_config('request.user_id',$1,false)", [value])
const migration = (name: string) =>
  readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8')

async function create(
  operationId: string,
  hour: string,
  clientId = client,
  locationId: string | null = null,
) {
  const result = await db.query<{ id: string }>(
    `select public.create_service_visit_local(
      $1,$2,$3,null,null,'Visita de prueba',$4,$5,'Europe/Madrid',30,'normal','',$6
    ) id`,
    [tenant, clientId, locationId, assigned, `${date} ${hour}:00`, operationId],
  )
  return result.rows[0]?.id
}

const readOffice = () =>
  db.query('select id,address,location_name from public.list_office_visits($1,$2,$2,null,0)', [
    tenant,
    date,
  ])
const readWorker = (tenantId = tenant) =>
  db.query('select id,address,location_name from public.my_assigned_visits($1,$2,$2)', [
    tenantId,
    date,
  ])

let historicalId: string | undefined
beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create type public.app_role as enum ('owner','admin','editor','technician','user','viewer');
    create table public.clients (id uuid, tenant_id uuid, name text, address text,
      billing_address text, archived_at timestamptz, primary key(id,tenant_id));
    create table public.service_locations (id uuid, tenant_id uuid, client_id uuid, name text,
      address text, timezone text, active boolean, primary key(id,tenant_id,client_id));
    create table public.service_assets(id uuid, tenant_id uuid, location_id uuid, status text);
    create table public.work_orders(id uuid, tenant_id uuid, client_id uuid, status text);
    create table public.profiles(id uuid, email text, full_name text);
    create table public.memberships(tenant_id uuid, user_id uuid, role public.app_role,
      primary key(tenant_id,user_id));
    create table public.work_team_members(tenant_id uuid, team_id uuid, user_id uuid);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.user_id', true),'')::uuid
    $$;
    create function public.has_role(t uuid, roles public.app_role[]) returns boolean
    language sql stable security definer set search_path='' as $$
      select coalesce((select m.role=any(roles) from public.memberships m
      where m.tenant_id=t and m.user_id=(select auth.uid())), false)
    $$;
    create function public.tenant_can_write(t uuid) returns boolean language sql as $$ select true $$;
    create function public.reject_work_history_change() returns trigger language plpgsql as $$
      begin raise exception 'immutable'; end;
    $$;
  `)
  await db.exec(await migration('20261027143421_service_visits_schedule.sql'))
  await db.exec(
    'alter table public.service_visits add column contract_id uuid, add column work_team_id uuid;',
  )
  const teamMigration = await migration('20261112080435_team_visit_access.sql')
  await db.exec(
    teamMigration.slice(0, teamMigration.indexOf('drop function public.transition_service_visit')),
  )
  // Reproduce the role added by 20261119173058_admin_personal_work for Mi Jornada.
  await db.exec(`
    do $migration$
    begin
      execute replace(
        pg_get_functiondef('public.my_assigned_visits(uuid,date,date)'::regprocedure),
        'array[''technician'', ''user'']::public.app_role[]',
        'array[''technician'', ''user'', ''admin'']::public.app_role[]'
      );
    end
    $migration$;
  `)
  await db.query(
    `insert into public.clients values
      ($1,$2,'Cliente',' Calle Principal 10 ','Domicilio fiscal privado',null),
      ($3,$2,'Sin dirección',null,'Domicilio fiscal alternativo',null),
      ($4,$5,'Empresa ajena','Otra empresa','Otro fiscal',null)`,
    [client, tenant, noAddressClient, foreignClient, otherTenant],
  )
  await db.query(
    "insert into public.service_locations values ($1,$2,$3,'Almacén','Calle Almacén 22','Europe/Madrid',true)",
    [location, tenant, client],
  )
  await db.query(
    "insert into public.memberships values ($1,$2,'admin'),($1,$3,'technician'),($1,$4,'technician')",
    [tenant, office, assigned, unassigned],
  )
  await db.exec('set role authenticated')
  await identity(office)
  historicalId = await create(id(20), '07:00')
  await db.exec('reset role')
  await db.exec(await migration('20261214093000_standalone_visit_address.sql'))
  await db.exec('set role authenticated')
}, 30000)

afterAll(() => db.close())

it('keeps new no-centre addresses stable, uses real locations, and only exposes assigned visits', async () => {
  const solo = await create(id(21), '08:00')
  const withLocation = await create(id(22), '09:00', client, location)
  const missing = await create(id(23), '10:00', noAddressClient)
  await expect(create(id(24), '11:00', foreignClient)).rejects.toMatchObject({ code: 'P0002' })
  await expect(create(id(25), '11:00', noAddressClient, location)).rejects.toMatchObject({
    code: 'P0409',
  })
  await db.exec('reset role')
  await db.query("update public.clients set address='Cambio posterior' where id=$1", [client])
  await db.exec('set role authenticated')
  expect(await create(id(21), '08:00')).toBe(solo)
  const snapshot = await db.query(
    'select location_id, service_address_snapshot from public.service_visits where id=$1',
    [solo],
  )
  expect(snapshot.rows).toEqual([
    { location_id: null, service_address_snapshot: 'Calle Principal 10' },
  ])
  const visible = [
    { id: historicalId, address: '', location_name: '' },
    { id: solo, address: 'Calle Principal 10', location_name: '' },
    { id: withLocation, address: 'Calle Almacén 22', location_name: 'Almacén' },
    { id: missing, address: '', location_name: '' },
  ]
  expect((await readOffice()).rows).toEqual(visible)
  expect((await readWorker()).rows).toEqual([])
  await identity(assigned)
  expect((await readWorker()).rows).toEqual(visible)
  await expect(readOffice()).rejects.toMatchObject({ code: '42501' })
  await expect(readWorker(otherTenant)).rejects.toMatchObject({ code: '42501' })
  await identity(unassigned)
  expect((await readWorker()).rows).toEqual([])
  await db.exec('reset role')
  await db.query('update public.service_visits set assigned_user_id=$1 where id=$2', [office, solo])
  await db.exec('set role authenticated')
  await identity(office)
  expect((await readWorker()).rows).toEqual([
    { id: solo, address: 'Calle Principal 10', location_name: '' },
  ])
})
