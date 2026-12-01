-- A margin is definitive only after an office user confirms the current cost set.
create table public.work_cost_review_state (
  tenant_id uuid not null,
  work_order_id uuid not null,
  cost_revision bigint not null default 0 check (cost_revision >= 0),
  reviewed_revision bigint not null default -1,
  reviewed_at timestamptz,
  reviewed_by uuid,
  primary key (tenant_id, work_order_id),
  foreign key (work_order_id, tenant_id)
    references public.work_orders (id, tenant_id) on delete restrict,
  check (reviewed_revision between -1 and cost_revision),
  check ((reviewed_revision = cost_revision) = (reviewed_at is not null and reviewed_by is not null))
);
alter table public.work_cost_review_state enable row level security;
revoke all on public.work_cost_review_state from public, anon, authenticated;
grant select on public.work_cost_review_state to service_role;

create function public.invalidate_work_cost_review() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.work_cost_review_state (
    tenant_id, work_order_id, cost_revision, reviewed_revision
  ) values (new.tenant_id, new.work_order_id, 1, 0)
  on conflict (tenant_id, work_order_id) do update set
    cost_revision = public.work_cost_review_state.cost_revision + 1,
    reviewed_at = null,
    reviewed_by = null;
  return new;
end;
$$;
revoke all on function public.invalidate_work_cost_review() from public, anon, authenticated;
create trigger work_cost_review_invalidate
  after insert on public.work_cost_entries
  for each row execute function public.invalidate_work_cost_review();

create function public.review_work_costs(
  p_tenant_id uuid, p_work_order_id uuid, p_expected_revision bigint
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  reviewer uuid := (select auth.uid());
  current_revision bigint;
  reviewed boolean;
begin
  if p_tenant_id is null or p_work_order_id is null
     or p_expected_revision is null or p_expected_revision < 0 then
    raise exception 'Datos de revisión inválidos' using errcode = '22023';
  end if;
  if reviewer is null or not public.has_role(
    p_tenant_id, array['owner', 'admin']::public.app_role[]
  ) then
    raise exception 'No tienes permiso para revisar los costes' using errcode = '42501';
  end if;
  if not public.tenant_can_write(p_tenant_id) then
    raise exception 'La empresa no puede revisar costes' using errcode = 'P0402';
  end if;
  perform 1 from public.work_orders
  where id = p_work_order_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'Trabajo no encontrado' using errcode = 'P0002'; end if;

  select coalesce((
    select s.cost_revision from public.work_cost_review_state s
    where s.tenant_id = p_tenant_id and s.work_order_id = p_work_order_id
  ), 0) into current_revision;
  if current_revision <> p_expected_revision then
    raise exception 'Los costes cambiaron desde la última consulta' using errcode = 'P0409';
  end if;
  insert into public.work_cost_review_state (
    tenant_id, work_order_id, cost_revision, reviewed_revision, reviewed_at, reviewed_by
  ) values (
    p_tenant_id, p_work_order_id, p_expected_revision, p_expected_revision,
    pg_catalog.now(), reviewer
  ) on conflict (tenant_id, work_order_id) do update set
    reviewed_revision = excluded.reviewed_revision,
    reviewed_at = excluded.reviewed_at,
    reviewed_by = excluded.reviewed_by
  where public.work_cost_review_state.cost_revision = excluded.cost_revision
  returning true into reviewed;
  if not coalesce(reviewed, false) then
    raise exception 'Los costes cambiaron desde la última consulta' using errcode = 'P0409';
  end if;
  return true;
end;
$$;
revoke all on function public.review_work_costs(uuid, uuid, bigint)
  from public, anon, authenticated;
grant execute on function public.review_work_costs(uuid, uuid, bigint) to authenticated;

alter function public.work_profitability_summary(uuid, uuid)
  rename to work_profitability_summary_before_cost_review;
revoke all on function public.work_profitability_summary_before_cost_review(uuid, uuid)
  from public, anon, authenticated;
create function public.work_profitability_summary(p_tenant_id uuid, p_work_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
  revision bigint;
  reviewed_revision bigint;
  reviewed_at timestamptz;
begin
  result := public.work_profitability_summary_before_cost_review(p_tenant_id, p_work_order_id);
  select s.cost_revision, s.reviewed_revision, s.reviewed_at
  into revision, reviewed_revision, reviewed_at
  from public.work_cost_review_state s
  where s.tenant_id = p_tenant_id and s.work_order_id = p_work_order_id;
  revision := coalesce(revision, 0);
  reviewed_revision := coalesce(reviewed_revision, -1);
  return result || jsonb_build_object(
    'costRevision', revision,
    'costsReviewed', reviewed_revision = revision,
    'costsReviewedAt', case when reviewed_revision = revision then reviewed_at else null end
  );
end;
$$;
revoke all on function public.work_profitability_summary(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.work_profitability_summary(uuid, uuid) to authenticated;