import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const admin = '20000000-0000-4000-8000-000000000001'
const owner = '20000000-0000-4000-8000-000000000002'
const unverified = '20000000-0000-4000-8000-000000000003'
const regularTenant = '20000000-0000-4000-8000-000000000004'
const getMigration = (name: string) =>
  readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), 'utf8')

async function loadFunctions(db: PGlite, migration: string, ...names: string[]) {
  const source = await getMigration(migration)
  for (const name of names) {
    const header = [`create function ${name}(`, `create or replace function ${name}(`].find(
      (value) => source.includes(value),
    )
    if (!header) throw new Error(`SQL function not found: ${name}`)
    const start = source.indexOf(header)
    const end = source.indexOf('$$;', source.indexOf('as $$', start) + 5)
    if (end < 0) throw new Error(`SQL function body not found: ${name}`)
    await db.exec(source.slice(start, end + 3))
  }
}

describe('manual company provisioning in PostgreSQL', () => {
  const db = new PGlite()
  const login = (id: string, role: 'anon' | 'authenticated' = 'authenticated') =>
    db.exec(
      `reset role; select set_config('request.jwt.claim.sub','${id}',false); set role ${role}`,
    )
  const provision = async (
    mode: 'external' | 'test' | 'courtesy',
    email = 'verified@example.com',
    request: string = crypto.randomUUID(),
  ) =>
    (
      await db.query<{ id: string }>(
        `select public.superadmin_create_manual_company($1,' Taller ' || $2,$3,$2,'standard','year',
          3,case when $2 = 'external' then (now() at time zone 'Europe/Madrid')::date + 7 end,0,array['procurement','procurement']) as id`,
        [request, mode, email],
      )
    ).rows[0]?.id

  beforeAll(async () => {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema app_private; create schema auth; create schema cron; create schema vault;
      create table cron.job(jobname text, active boolean);
      insert into cron.job values ('subscription-invoice-handoffs',true);
      create table vault.secrets(name text);
      insert into vault.secrets values ('abaco_project_url'),('cron_secret');
      create table app_private.referral_rewards_config(singleton boolean,enabled boolean);
      grant usage on schema app_private to authenticated;
      create function auth.uid() returns uuid language sql stable
        return nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;
      create function public.is_platform_superadmin() returns boolean language sql stable
        return auth.uid() = '${admin}'::uuid;
      create table auth.users (
        id uuid primary key, email text, email_confirmed_at timestamptz, banned_until timestamptz,
        deleted_at timestamptz, raw_user_meta_data jsonb
      );
      create table public.profiles(id uuid primary key references auth.users(id));
      insert into auth.users (id,email,email_confirmed_at) values
        ('${admin}','admin@example.com',now()),('${owner}','verified@example.com',now()),
        ('${unverified}','unverified@example.com',null);
      insert into public.profiles select id from auth.users;
      create table public.tenants (
        id uuid primary key default gen_random_uuid(), name text not null, plan text not null default 'trial',
        subscription_status text not null default 'trialing', is_complimentary boolean not null default false,
        billing_interval text, current_period_end timestamptz, cancel_at_period_end boolean not null default false,
        created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
        trial_ends_at timestamptz, past_due_since timestamptz, billing_seats integer, billing_net_cents integer,
        billing_vat_percent integer default 21, billing_paid_vat_percent integer default 21,
        billing_fixed_net_cents integer, next_plan text, next_interval text, next_billing_net_cents integer,
        next_billing_seats integer, next_billing_managed boolean default false
      );
      create table public.memberships(tenant_id uuid references tenants(id),user_id uuid references profiles(id),
        role text,primary key(tenant_id,user_id));
      create table app_private.company_onboarding(tenant_id uuid references tenants(id),owner_id uuid,booked_at timestamptz);
      create table app_private.referral_codes(tenant_id uuid,code text);
      create table app_private.referral_attributions(tenant_id uuid,referrer_tenant_id uuid,code text);
      create table app_private.platform_archived_companies(tenant_id uuid,archived_at timestamptz,restored_at timestamptz);
      create table public.billing_catalog(plan text,seats integer,monthly_cents integer,yearly_cents integer,seat_monthly_cents integer);
      insert into public.billing_catalog values ('standard',1,3480,34800,500),('team',5,5980,59800,0);
      create table public.billing_module_catalog(code text primary key,status text,monthly_cents integer,yearly_cents integer);
      insert into public.billing_module_catalog values
        ('procurement','pilot',2300,23000),('workers','pilot',600,6000),('mcp','planned',9900,99000);
      create table public.tenant_modules (
        tenant_id uuid references tenants(id), module_code text references billing_module_catalog(code),
        enabled boolean, gifted boolean, updated_by uuid references auth.users(id), next_enabled boolean,
        monthly_cents integer, yearly_cents integer, updated_at timestamptz default now(), primary key(tenant_id,module_code)
      );
      create table public.billing_payments (
        id uuid primary key default gen_random_uuid(), tenant_id uuid references tenants(id),merchant_order text,kind text,plan text,period text,seats integer,
        net_cents integer,module_net_cents integer,vat_percent integer,amount_cents integer,
        status text default 'pending',created_at timestamptz default now()
      );
      create table app_private.subscription_invoice_handoffs(payment_id uuid,recipient jsonb);
      create table public.billing_methods(tenant_id uuid primary key references tenants(id),redsys_reference text);
      create table public.billing_agreement_log (
        tenant_id uuid references tenants(id), actor_id uuid, previous_terms jsonb, scheduled_terms jsonb
      );
      insert into tenants(id,name,plan,subscription_status,billing_interval,billing_seats,current_period_end)
        values('${regularTenant}','Cliente con renovación','standard','active','month',1,now()-interval '1 day');
      insert into billing_methods values('${regularTenant}','normal-test-reference');
    `)
    await loadFunctions(db, '20261013204758_billing', 'public.plan_price_cents')
    await loadFunctions(db, '20261122195851_per_person_pricing', 'public.billing_catalog_net')
    await loadFunctions(
      db,
      '20261120120524_subscription_pricing_tiers_and_module_gifts',
      'public.plan_member_limit',
      'app_private.billing_terms',
      'app_private.billing_module_net',
      'public.billing_reserve_renewal',
      'public.billing_manage',
    )
    await loadFunctions(
      db,
      '20261118163151_billing_catalog_scale',
      'app_private.billing_total',
      'app_private.billing_require_capacity',
      'public.enforce_member_limit',
      'public.billing_due_renewals',
    )
    await loadFunctions(
      db,
      '20261109145754_complimentary_tenants',
      'public.expire_subscriptions',
      'public.prevent_complimentary_payment',
    )
    await loadFunctions(db, '20261126185711_guided_company_onboarding', 'public.create_company')
    await loadFunctions(
      db,
      '20261118213552_subscription_invoice_handoff',
      'public.reserve_subscription_invoice_payment',
    )
    await db.exec(`alter function public.reserve_subscription_invoice_payment(uuid,jsonb,text,uuid,text,text,text,integer,integer)
      rename to reserve_subscription_invoice_payment_undiscounted`)
    await loadFunctions(
      db,
      '20261123203427_referral_invoice_reservations',
      'public.reserve_subscription_invoice_payment',
    )
    await loadFunctions(
      db,
      '20261127164726_platform_pricing_catalog',
      'public.reserve_onboarding_payment',
    )
    await loadFunctions(
      db,
      '20261127164315_platform_overview',
      'app_private.platform_company_bucket',
    )
    await loadFunctions(
      db,
      '20261127171520_platform_company_administration',
      'app_private.platform_managed_company_bucket',
    )
    await db.exec(`
      create trigger memberships_enforce_limit before insert on public.memberships
      for each row execute function public.enforce_member_limit();
      create trigger billing_payments_prevent_complimentary before insert on public.billing_payments
      for each row execute function public.prevent_complimentary_payment();
    `)
    await db.exec(await getMigration('20261130163000_superadmin_manual_company'))
  }, 30_000)

  afterAll(() => db.close())

  it('gates creation to a superadmin and only links a verified owner with an app profile', async () => {
    await login('', 'anon')
    await expect(provision('test')).rejects.toMatchObject({ code: '42501' })
    await login(owner)
    await expect(provision('courtesy')).rejects.toMatchObject({ code: '42501' })
    await login(admin)
    await expect(provision('test', 'unverified@example.com')).rejects.toThrow('correo verificado')
    await db.exec('reset role')
    expect((await db.query('select id from tenants')).rows).toEqual([{ id: regularTenant }])
  })

  it('creates all manual modes once, assigning plan, admin and modules without posting a payment', async () => {
    await login(admin)
    const request = crypto.randomUUID()
    const test = await provision('test', ' VERIFIED@example.com ', request)
    expect(test).toBeTruthy()
    expect(await provision('test', 'verified@example.com', request)).toBe(test)
    const courtesy = await provision('courtesy')
    const external = await provision('external')
    await db.exec('reset role')
    for (const [id, mode, complimentary] of [
      [test, 'test', true],
      [courtesy, 'courtesy', true],
      [external, 'external', false],
    ]) {
      expect(
        (
          await db.query(
            `
        select t.platform_access_mode,t.is_complimentary,t.billing_seats,t.billing_vat_percent,
          public.tenant_can_write(t.id) as writable,m.role,m.user_id,mdu.gifted
        from tenants t join memberships m on m.tenant_id=t.id
        join tenant_modules mdu on mdu.tenant_id=t.id where t.id=$1`,
            [id],
          )
        ).rows[0],
      ).toEqual({
        platform_access_mode: mode,
        is_complimentary: complimentary,
        billing_seats: 3,
        billing_vat_percent: 0,
        writable: true,
        role: 'admin',
        user_id: owner,
        gifted: true,
      })
    }
    expect((await db.query('select tenant_id from billing_payments')).rows).toEqual([])
    expect((await db.query('select tenant_id from app_private.company_onboarding')).rows).toEqual(
      [],
    )
    expect((await db.query('select tenant_id from billing_agreement_log')).rows).toHaveLength(3)
  })

  it('blocks charges and expiry before cron, but preserves the ordinary renewal and onboarding path', async () => {
    await login(admin)
    const external = await provision('external')
    await db.exec('reset role')
    await expect(
      db.query("insert into billing_methods values($1,'invalid')", [external]),
    ).rejects.toThrow('externamente')
    await expect(
      db.query("insert into billing_payments(tenant_id,merchant_order) values($1,'bad-order')", [
        external,
      ]),
    ).rejects.toThrow('externamente')
    await db.query("update tenants set current_period_end=now()-interval '1 second' where id=$1", [
      external,
    ])
    expect(
      (await db.query('select public.tenant_can_write($1) as writable', [external])).rows,
    ).toEqual([{ writable: false }])
    expect((await db.query('select tenant_id from public.billing_due_renewals()')).rows).toEqual([
      { tenant_id: regularTenant },
    ])
    expect(
      (await db.query("select public.billing_reserve_renewal($1,'blocked') as amount", [external]))
        .rows,
    ).toEqual([{ amount: null }])
    expect(
      (
        await db.query("select public.billing_reserve_renewal($1,'normal') as amount", [
          regularTenant,
        ])
      ).rows,
    ).toEqual([{ amount: 4211 }])
    expect((await db.query('select public.expire_subscriptions() as expired')).rows).toEqual([
      { expired: 1 },
    ])
    await login(owner)
    const result = await db.query<{ id: string }>(
      "select public.create_company('Alta del cliente') as id",
    )
    await db.exec('reset role')
    expect(
      (
        await db.query(
          `
      select platform_access_mode,is_complimentary,public.tenant_can_write(t.id) as writable,
        (o.tenant_id is not null) as onboarding
      from tenants t left join app_private.company_onboarding o on o.tenant_id=t.id where t.id=$1
    `,
          [result.rows[0]?.id],
        )
      ).rows,
    ).toEqual([
      { platform_access_mode: null, is_complimentary: false, writable: false, onboarding: true },
    ])
  })

  it('extends manual access and updates terms only when the selected revision is still current', async () => {
    await login(admin)
    const id = await provision('external')
    const read = () =>
      db.query<{ state: { updated_at: string; seats: number; vat: number } }>(
        'select public.superadmin_manual_company($1) as state',
        [id],
      )
    const before = (await read()).rows[0]?.state
    const edit = (revision: string | undefined) =>
      db.query(
        `select public.superadmin_update_manual_company($1,$2,'standard','month',5,
        (now() at time zone 'Europe/Madrid')::date+20,21)`,
        [id, revision],
      )
    await edit(before?.updated_at)
    expect((await read()).rows[0]?.state).toMatchObject({ seats: 5, vat: 21, mode: 'external' })
    await expect(edit(before?.updated_at)).rejects.toMatchObject({ code: '40001' })
    await db.exec('reset role')
    expect(
      (
        await db.query(
          'select billing_interval,plan,cancel_at_period_end from tenants where id=$1',
          [id],
        )
      ).rows,
    ).toEqual([{ billing_interval: 'month', plan: 'standard', cancel_at_period_end: true }])
    expect(
      (
        await db.query('select count(*)::int as n from billing_agreement_log where tenant_id=$1', [
          id,
        ])
      ).rows,
    ).toEqual([{ n: 2 }])
  })

  it('grants audited courtesy to an unpaid company without changing the agreement or fabricating a payment', async () => {
    await db.exec('reset role')
    const unpaid = '20000000-0000-4000-8000-000000000021'
    await db.query(
      `insert into tenants(id,name,plan,billing_seats)
      values($1,'Firma sin pagar','business',15)`,
      [unpaid],
    )
    await db.query(`insert into app_private.company_onboarding(tenant_id,owner_id) values($1,$2)`, [
      unpaid,
      owner,
    ])
    await db.query(
      `insert into billing_payments(tenant_id,merchant_order,status)
      values($1,'previous-failed','failed')`,
      [unpaid],
    )
    const grant = () => db.query('select public.superadmin_grant_company_courtesy($1)', [unpaid])
    await login(owner)
    await expect(grant()).rejects.toMatchObject({ code: '42501' })
    await login(admin)
    await grant()
    await grant()
    await db.exec('reset role')
    expect(
      (
        await db.query(
          `
      select plan, billing_seats, subscription_status, is_complimentary, platform_access_mode,
        public.tenant_can_write(id) as writable
      from tenants where id=$1`,
          [unpaid],
        )
      ).rows,
    ).toEqual([
      {
        plan: 'business',
        billing_seats: 15,
        subscription_status: 'trialing',
        is_complimentary: true,
        platform_access_mode: 'courtesy',
        writable: true,
      },
    ])
    expect(
      (
        await db.query('select merchant_order,status from billing_payments where tenant_id=$1', [
          unpaid,
        ])
      ).rows,
    ).toEqual([{ merchant_order: 'previous-failed', status: 'failed' }])
    expect(
      (
        await db.query('select owner_id from app_private.company_onboarding where tenant_id=$1', [
          unpaid,
        ])
      ).rows,
    ).toEqual([{ owner_id: owner }])
    expect(
      (
        await db.query(
          `
      select actor_id, app_private.platform_safe_agreement(previous_terms) as before,
        app_private.platform_safe_agreement(scheduled_terms) as after
      from billing_agreement_log where tenant_id=$1`,
          [unpaid],
        )
      ).rows,
    ).toEqual([
      { actor_id: admin, before: { access_mode: 'automatic' }, after: { access_mode: 'courtesy' } },
    ])
  })

  it('keeps pending payments, unresolved renewals and active periods out of courtesy', async () => {
    await db.exec('reset role')
    const guarded = '20000000-0000-4000-8000-000000000022'
    await db.query(
      `insert into tenants(id,name,plan,subscription_status,billing_interval,billing_seats,current_period_end)
      values($1,'Abono activo','standard','active','month',3,now()+interval '1 day')`,
      [guarded],
    )
    await db.query(
      `insert into billing_payments(tenant_id,merchant_order) values($1,'pending-test')`,
      [guarded],
    )
    const grant = () => db.query('select public.superadmin_grant_company_courtesy($1)', [guarded])
    await login(admin)
    await expect(grant()).rejects.toThrow('Hay un pago en curso')
    await db.exec(
      "reset role; update billing_payments set status='failed' where merchant_order='pending-test'",
    )
    await db.query("update tenants set subscription_status='past_due' where id=$1", [guarded])
    await login(admin)
    await expect(grant()).rejects.toThrow('Hay un cobro fallido pendiente')
    await db.exec('reset role')
    await db.query("update tenants set subscription_status='active' where id=$1", [guarded])
    await login(admin)
    await expect(grant()).rejects.toThrow('Primero pausa la renovación')
    await db.exec('reset role')
    await db.query('update tenants set cancel_at_period_end=true where id=$1', [guarded])
    await login(admin)
    await expect(grant()).rejects.toThrow('Hay un periodo activo')
    await db.exec('reset role')
    expect(
      (await db.query('select is_complimentary,billing_seats from tenants where id=$1', [guarded]))
        .rows,
    ).toEqual([{ is_complimentary: false, billing_seats: 3 }])
    expect(
      (await db.query('select actor_id from billing_agreement_log where tenant_id=$1', [guarded]))
        .rows,
    ).toEqual([])
  })

  it('rejects the shipped checkout, onboarding and new method paths after courtesy is granted', async () => {
    const trial = '20000000-0000-4000-8000-000000000031'
    const lateCheckout = (tenant: string, total = 42108) =>
      db.query(
        `select public.reserve_subscription_invoice_payment(
      $1,'{}','late-checkout',$2,'checkout','standard','year',1,$3)`,
        [tenant, owner, total],
      )
    await db.exec('reset role')
    await db.query(`insert into tenants(id,name) values($1,'Alta detenida')`, [trial])
    await db.query("insert into memberships values($1,$2,'admin')", [trial, owner])
    await db.query('insert into app_private.company_onboarding(tenant_id,owner_id) values($1,$2)', [
      trial,
      owner,
    ])
    await db.query("insert into billing_methods values($1,'historical-reference')", [trial])
    await login(admin)
    await db.query('select public.superadmin_grant_company_courtesy($1)', [trial])
    const test = await provision('test')
    const external = await provision('external')
    if (!test || !external) throw new Error('Fixture provision failed')
    await db.exec('reset role; set role service_role')
    await expect(lateCheckout(trial)).rejects.toThrow('acceso de cortesía')
    await expect(lateCheckout(test)).rejects.toThrow('acceso de cortesía')
    await expect(
      db.query(
        `select public.reserve_onboarding_payment(
      $1,'{}','late-onboarding',$2,'year',1,42108,array[]::text[])`,
        [trial, owner],
      ),
    ).rejects.toThrow('La empresa no admite este alta')
    await db.exec('reset role')
    await db.query(
      "update tenants set subscription_status='canceled', current_period_end=now()-interval '1 second' where id=$1",
      [external],
    )
    await db.exec('set role service_role')
    await expect(lateCheckout(external, 34800)).rejects.toThrow('externamente')
    await db.exec('reset role')
    for (const id of [trial, test]) {
      await expect(
        db.query("insert into billing_methods values($1,'new-reference')", [id]),
      ).rejects.toThrow('acceso de cortesía')
      await expect(
        db.query(
          "insert into billing_payments(tenant_id,merchant_order) values($1,'direct-payment')",
          [id],
        ),
      ).rejects.toThrow('acceso de cortesía')
    }
    await expect(
      db.query("update billing_methods set redsys_reference='new-reference' where tenant_id=$1", [
        trial,
      ]),
    ).rejects.toThrow('acceso de cortesía')
    expect(
      (await db.query('select redsys_reference from billing_methods where tenant_id=$1', [trial]))
        .rows,
    ).toEqual([{ redsys_reference: 'historical-reference' }])
    expect(
      (
        await db.query('select tenant_id from billing_payments where tenant_id in ($1,$2,$3)', [
          trial,
          test,
          external,
        ])
      ).rows,
    ).toEqual([])
  })

  it('the normal billing path charges contracted enabled pilot modules separately from an agreed base', async () => {
    const trial = '20000000-0000-4000-8000-000000000032'
    await db.exec('reset role')
    await db.query(
      `insert into tenants(id,name,billing_fixed_net_cents,next_plan,next_interval,next_billing_seats)
      values($1,'Alta ordinaria',29750,'standard','year',3)`,
      [trial],
    )
    await db.query("insert into memberships values($1,$2,'admin')", [trial, owner])
    await db.query(
      `insert into tenant_modules(tenant_id,module_code,enabled,gifted,monthly_cents,yearly_cents)
      values ($1,'procurement',true,false,1900,19000),
        ($1,'mcp',true,false,5000,50000),($1,'workers',false,true,5000,50000)`,
      [trial],
    )
    const total = await db.query(
      `select public.billing_manage($1,$2,'checkout','standard','year',3,58988,'ordinary-checkout') as total`,
      [trial, owner],
    )
    expect(total.rows).toEqual([{ total: 58988 }])
    expect(
      (
        await db.query(`select net_cents,module_net_cents from billing_payments
      where merchant_order='ordinary-checkout'`)
      ).rows,
    ).toEqual([{ net_cents: 48750, module_net_cents: 19000 }])
  })
})
