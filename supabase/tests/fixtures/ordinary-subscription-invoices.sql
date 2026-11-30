create role anon;
create role authenticated;
create role service_role;
create schema auth;
create schema app_private;
create schema cron;

create function auth.uid() returns uuid language sql as
  $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create function public.is_platform_superadmin() returns boolean language sql as
  $$ select auth.uid() = '10000000-0000-4000-8000-000000000004' $$;
create type public.app_role as enum ('owner', 'admin', 'worker');
create table public.tenants (id uuid primary key, current_period_end timestamptz);
create table public.memberships (tenant_id uuid, user_id uuid, role public.app_role);
create function public.has_role(p_tenant uuid,p_roles public.app_role[]) returns boolean language sql as
  $$ select exists(select 1 from public.memberships where tenant_id=p_tenant and user_id=auth.uid() and role=any(p_roles)) $$;
create table public.billing_payments (
  id uuid primary key, tenant_id uuid not null, merchant_order text,
  status text, settled_at timestamptz, kind text, plan text, period text,
  net_cents integer, amount_cents integer, vat_percent integer
);
create function cron.schedule(name text, schedule text, command text) returns integer language sql as $$ select 1 $$;
