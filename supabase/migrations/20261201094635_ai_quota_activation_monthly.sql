-- Quota is per person, but a company module follows its first confirmed payment.
-- Keep company-level dates in a private table, separate from mutable settings.
create table app_private.ai_company_quota_anchors (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  paid_at timestamptz,
  courtesy_at timestamptz,
  module_fallback_at timestamptz
);
alter table app_private.ai_company_quota_anchors enable row level security;
revoke all on app_private.ai_company_quota_anchors from public, anon, authenticated, service_role;

alter table app_private.ai_assignments add column quota_activated_at timestamptz;
-- Repeated updates, grace periods, and toggling a flag must not reset the cycle.
create function app_private.record_ai_assignment_activation() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.quota_activated_at := coalesce(old.quota_activated_at, new.quota_activated_at);
  end if;
  if new.enabled and new.quota_activated_at is null then
    new.quota_activated_at := now();
  end if;
  return new;
end;
$$;
create trigger ai_assignment_record_activation before insert or update on app_private.ai_assignments
for each row execute function app_private.record_ai_assignment_activation();

create function app_private.record_ai_courtesy_activation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.is_complimentary then
    insert into app_private.ai_company_quota_anchors as q (tenant_id, courtesy_at)
      values (new.id, now())
      on conflict (tenant_id) do update set courtesy_at = excluded.courtesy_at
      where q.courtesy_at is null;
  end if;
  return new;
end;
$$;
create trigger tenants_record_ai_courtesy after insert or update of is_complimentary on public.tenants
for each row execute function app_private.record_ai_courtesy_activation();

create function app_private.record_ai_gift_activation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.module_code = 'ai' and new.gifted then
    insert into app_private.ai_company_quota_anchors as q (tenant_id, module_fallback_at)
      values (new.tenant_id, now())
      on conflict (tenant_id) do update set module_fallback_at = excluded.module_fallback_at
      where q.module_fallback_at is null;
  end if;
  return new;
end;
$$;
create trigger tenant_modules_record_ai_gift after insert or update of gifted on public.tenant_modules
for each row execute function app_private.record_ai_gift_activation();

-- This internal hook is reached only by successful, real billing settlement
-- (including a genuine subscription settled with an existing referral balance).
-- Scheduling the add-on, failed notices, sandbox payments, and a renewal for an
-- continuing module without a new selection do not write an anchor.
create or replace function app_private.apply_paid_modules(p_tenant uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if exists (
    select 1 from public.tenant_modules m where m.tenant_id = p_tenant
      and m.module_code = 'ai' and m.next_enabled is true and not m.gifted
      and (m.monthly_cents > 0 or m.yearly_cents > 0)
  ) then
    insert into app_private.ai_company_quota_anchors as q (tenant_id, paid_at)
      values (p_tenant, now())
      on conflict (tenant_id) do update set paid_at = excluded.paid_at
      where q.paid_at is null;
  end if;
  update public.tenant_modules set enabled = next_enabled, next_enabled = null
  where tenant_id = p_tenant and next_enabled is not null;
end;
$$;
revoke all on function app_private.record_ai_assignment_activation(),
  app_private.record_ai_courtesy_activation(), app_private.record_ai_gift_activation(),
  app_private.apply_paid_modules(uuid) from public, anon, authenticated, service_role;

-- Backfill after the trigger DDL has locked the source tables, so a grant that
-- races the migration is either covered here or captured by the new trigger.
update app_private.ai_assignments a
  set quota_activated_at = least(m.created_at, now())
  from public.memberships m
  where m.tenant_id = a.tenant_id and m.user_id = a.user_id and a.enabled;

insert into app_private.ai_company_quota_anchors(tenant_id, courtesy_at)
select t.id, coalesce(
  (select min(l.changed_at) from public.billing_agreement_log l
    where l.tenant_id = t.id and l.scheduled_terms->>'access_mode' = 'courtesy'),
  least(t.created_at, now())
)
from public.tenants t where t.is_complimentary;

-- Older module orders only stored the aggregate module price. When the activation
-- cannot be proven from the recorded schedule and a settled order, keep a fixed
-- fallback date rather than guessing from each renewal's (mutable) period end.
insert into app_private.ai_company_quota_anchors(tenant_id, paid_at, module_fallback_at)
select m.tenant_id,
  case when m.enabled and not m.gifted then (
    select min(p.settled_at) from public.billing_payments p
      cross join lateral (select case p.period when 'year' then m.yearly_cents else m.monthly_cents end rate) a
    where p.tenant_id = m.tenant_id and p.status = 'succeeded'
      and p.settled_at >= m.updated_at and p.settled_at <= now()
      and a.rate > 0 and p.module_net_cents >= a.rate
  ) end,
  coalesce(
    (select min(e.occurred_at) from app_private.platform_activity_events e
      where e.tenant_id = m.tenant_id and e.subject = 'ai' and e.kind = 'cortesia_modulo'
        and e.after_value->>'gifted' = 'true'),
    least(m.updated_at, now())
  )
from public.tenant_modules m where m.module_code = 'ai' and (m.enabled or m.gifted)
on conflict (tenant_id) do update set
  paid_at = excluded.paid_at, module_fallback_at = excluded.module_fallback_at;

create function app_private.ai_quota_anchor(p_tenant uuid, p_user uuid, p_now timestamptz)
returns timestamptz language sql stable set search_path = '' as $$
  select coalesce(
    case when not t.is_complimentary and m.enabled and named.eligible and q.paid_at <= p_now
      then q.paid_at end,
    case when not t.is_complimentary and a.enabled and a.valid_until > p_now and a.quota_activated_at <= p_now
      then a.quota_activated_at end,
    case when t.is_complimentary then q.courtesy_at end,
    case when named.eligible then q.module_fallback_at end
  )
  from public.tenants t
  left join app_private.ai_company_quota_anchors q on q.tenant_id = t.id
  left join public.tenant_modules m on m.tenant_id = t.id and m.module_code = 'ai'
  left join app_private.ai_assignments a on a.tenant_id = t.id and a.user_id = p_user
  cross join lateral (select app_private.has_paid_company_ai(t.id,p_user) eligible) named
  where t.id = p_tenant;
$$;

-- Recompute both boundaries from the original Madrid-local anniversary, not
-- from the previous boundary: 31 Jan -> 28/29 Feb -> 31 Mar, without DST drift.
create function app_private.ai_quota_cycle(p_anchor timestamptz, p_now timestamptz)
returns table (starts_at timestamptz, ends_at timestamptz)
language plpgsql immutable strict set search_path = '' as $$
declare
  local_anchor timestamp := p_anchor at time zone 'Europe/Madrid';
  local_now timestamp := p_now at time zone 'Europe/Madrid';
  n integer := greatest(0,
    12 * (extract(year from local_now) - extract(year from local_anchor))::integer
    + (extract(month from local_now) - extract(month from local_anchor))::integer);
begin
  starts_at := case when n = 0 then p_anchor
    else (local_anchor + make_interval(months => n)) at time zone 'Europe/Madrid' end;
  if n > 0 and starts_at > p_now then
    n := n - 1;
    starts_at := case when n = 0 then p_anchor
      else (local_anchor + make_interval(months => n)) at time zone 'Europe/Madrid' end;
  end if;
  ends_at := (local_anchor + make_interval(months => n + 1)) at time zone 'Europe/Madrid';
  return next;
end;
$$;

-- Calendar buckets have no request timestamps, so do not split or rewrite them.
-- Count the overlapping buckets conservatively only for the cycle active at
-- cutover. Reading those buckets also covers old requests already in flight.
do $migration$
begin
  execute format(
    $sql$create function app_private.ai_quota_cutover() returns timestamptz
      language sql immutable set search_path = '' as %L$sql$,
    format('select %L::timestamptz', transaction_timestamp())
  );
end;
$migration$;

create function app_private.ai_legacy_quota_used(
  p_tenant uuid, p_user uuid, p_start timestamptz, p_end timestamptz
) returns integer language sql stable set search_path = '' as $$
  select case when p_start <= app_private.ai_quota_cutover()
                    and app_private.ai_quota_cutover() < p_end then (
    select least(500, coalesce(sum(u.requests),0))::integer from app_private.ai_monthly_usage u
    where u.tenant_id = p_tenant and u.user_id = p_user
      and u.month between date_trunc('month',p_start at time zone 'Europe/Madrid')::date
                      and date_trunc('month',app_private.ai_quota_cutover() at time zone 'Europe/Madrid')::date
  ) else 0 end;
$$;

create table app_private.ai_rolling_usage (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  starts_at timestamptz not null,
  requests integer not null check (requests between 1 and 500),
  primary key (tenant_id, user_id, starts_at)
);
alter table app_private.ai_rolling_usage enable row level security;
revoke all on app_private.ai_rolling_usage from public, anon, authenticated, service_role;
revoke all on function app_private.ai_quota_anchor(uuid,uuid,timestamptz),
  app_private.ai_quota_cycle(timestamptz,timestamptz), app_private.ai_quota_cutover(),
  app_private.ai_legacy_quota_used(uuid,uuid,timestamptz,timestamptz)
  from public, anon, authenticated, service_role;

-- The existing authorization RPCs already lock the same tenant and member for
-- every chargeable action; only the shared credit accounting changes.
create or replace function app_private.consume_ai_credit(p_tenant uuid, p_user uuid) returns text
language plpgsql set search_path = '' as $$
declare
  at_time timestamptz := statement_timestamp();
  current_cycle record;
  legacy_used integer;
  reserved integer;
begin
  select * into current_cycle
  from app_private.ai_quota_cycle(app_private.ai_quota_anchor(p_tenant,p_user,at_time),at_time);
  if not found then return 'limit'; end if;
  legacy_used := app_private.ai_legacy_quota_used(
    p_tenant,p_user,current_cycle.starts_at,current_cycle.ends_at);
  if legacy_used < 500 then
    insert into app_private.ai_rolling_usage as usage (tenant_id,user_id,starts_at,requests)
      values (p_tenant,p_user,current_cycle.starts_at,1)
      on conflict (tenant_id,user_id,starts_at) do update set requests = usage.requests + 1
        where usage.requests < 500 - legacy_used returning requests into reserved;
    if reserved is not null then return 'allowed'; end if;
  end if;
  update app_private.ai_credit_balances set credits = credits - 1
    where tenant_id = p_tenant and user_id = p_user and credits > 0 returning credits into reserved;
  return case when reserved is null then 'limit' else 'allowed' end;
end;
$$;

create or replace function public.ai_my_credits(p_tenant uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.ai_my_access(p_tenant) then (
    select jsonb_build_object(
      'monthly_limit', 500,
      'monthly_used', least(500, coalesce(u.requests,0) +
        app_private.ai_legacy_quota_used(p_tenant,me.user_id,c.starts_at,c.ends_at)),
      'extra_remaining', coalesce(b.credits,0),
      'renews_at', c.ends_at
    )
    from (select auth.uid() user_id, statement_timestamp() at_time) me
    cross join lateral app_private.ai_quota_cycle(
      app_private.ai_quota_anchor(p_tenant,me.user_id,me.at_time),me.at_time) c
    left join app_private.ai_rolling_usage u on u.tenant_id = p_tenant
      and u.user_id = me.user_id and u.starts_at = c.starts_at
    left join app_private.ai_credit_balances b on b.tenant_id = p_tenant and b.user_id = me.user_id
  ) else null end;
$$;
notify pgrst, 'reload schema';
