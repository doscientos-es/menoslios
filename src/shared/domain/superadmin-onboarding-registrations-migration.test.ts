import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

describe('platform guided registrations', () => {
  const db = new PGlite()

  beforeAll(async () => {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema app_private;
      create function public.is_platform_superadmin() returns boolean language sql stable as $$
        select current_setting('fixture.role', true) = 'superadmin';
      $$;
      create table public.tenants (
        id uuid primary key, name text not null, created_at timestamptz not null default now(),
        is_complimentary boolean not null default false,
        subscription_status text not null default 'trialing', current_period_end timestamptz
      );
      create table app_private.company_onboarding (
        tenant_id uuid primary key references public.tenants, owner_id uuid, booking_reference uuid,
        booked_at timestamptz, appointment_at timestamptz
      );
      create table app_private.platform_archived_companies (
        tenant_id uuid primary key references public.tenants, archived_at timestamptz, restored_at timestamptz
      );
      create table public.billing_payments (
        id integer generated always as identity, tenant_id uuid not null references public.tenants,
        kind text not null, status text not null, created_at timestamptz not null default now()
      );
      insert into public.tenants (id,name,created_at)
      select ('aa000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid, 'Registro '||n, timestamp with time zone '2030-01-05 12:00Z' from generate_series(1,53) n;
      update public.tenants set name='Taller 100% Equipo' where id='aa000000-0000-0000-0000-000000000053';
      update public.tenants set subscription_status='active', current_period_end=now()+interval '30 days'
        where id in ('aa000000-0000-0000-0000-000000000052','aa000000-0000-0000-0000-000000000053');
      insert into app_private.company_onboarding (tenant_id,owner_id,booking_reference)
      select id, 'bb000000-0000-0000-0000-000000000001', 'cc000000-0000-0000-0000-000000000001'
      from public.tenants where name <> 'Registro 1';
      insert into app_private.platform_archived_companies values ('aa000000-0000-0000-0000-000000000051',now(),null);
      insert into public.billing_payments (tenant_id,kind,status)
      values ('aa000000-0000-0000-0000-000000000052','first','succeeded'), ('aa000000-0000-0000-0000-000000000053','first','succeeded');
      update app_private.company_onboarding set booked_at=now(), appointment_at='2030-01-15T10:00:00Z'
        where tenant_id='aa000000-0000-0000-0000-000000000053';
    `)
    await db.exec(
      await readFile(
        new URL(
          '../../../supabase/migrations/20261213223410_superadmin_onboarding_registrations.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    )
    await db.exec('set role authenticated')
  })

  afterAll(async () => db.close())

  async function registrations(q = '', stage: string | null = null, offset = 0) {
    const { rows } = await db.query<{ value: { total: number; rows: Record<string, unknown>[] } }>(
      'select public.superadmin_onboarding_registrations($1,$2,$3) as value',
      [q, stage, offset],
    )
    const result = rows[0]?.value
    if (!result) throw new Error('Missing fixture RPC response')
    return result
  }

  it('refuses ordinary users and allows only the safe projection to a platform admin', async () => {
    await db.query("select set_config('fixture.role','tenant-admin', false)")
    await expect(registrations()).rejects.toThrow('No autorizado')
    await db.query("select set_config('fixture.role','superadmin', false)")
    const result = await registrations(' taller 100% ', 'complete')
    expect(result.total).toBe(1)
    expect(result.rows[0]).toMatchObject({
      name: 'Taller 100% Equipo',
      stage: 'complete',
      appointment_at: expect.any(String),
    })
    expect(Object.keys(result.rows[0] ?? {}).sort()).toEqual([
      'appointment_at',
      'created_at',
      'id',
      'name',
      'stage',
    ])
    expect(
      (
        await db.query(
          "select has_function_privilege('anon','public.superadmin_onboarding_registrations(text,text,integer)','execute') as allowed",
        )
      ).rows,
    ).toEqual([{ allowed: false }])
  })

  it('paginates deterministically, filters by stage and excludes companies without a guided registration', async () => {
    await db.query("select set_config('fixture.role','superadmin', false)")
    const first = await registrations()
    const second = await registrations('', null, 50)
    expect(first.total).toBe(52)
    expect(first.rows).toHaveLength(50)
    expect(second.rows).toHaveLength(2)
    expect(new Set([...first.rows, ...second.rows].map((row) => row.id)).size).toBe(52)
    expect(first.rows[0]?.name).toBe('Taller 100% Equipo')
    expect((await registrations('', 'booking')).rows).toMatchObject([
      { name: 'Registro 52', appointment_at: null },
    ])
    expect(
      (await registrations('Registro 1', null)).rows.some((row) => row.name === 'Registro 1'),
    ).toBe(false)
    expect((await registrations('', 'archived')).rows).toMatchObject([{ name: 'Registro 51' }])
    await expect(registrations('', 'unknown')).rejects.toThrow('Filtros de altas no válidos')
  })
})
