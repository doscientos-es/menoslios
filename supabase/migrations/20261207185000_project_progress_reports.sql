-- Progress belongs to the accepted estimate, not the mutable service catalog or
-- operational task list. Drafts are editable; confirmed reports are append-only.
alter table public.estimate_lines
  add constraint estimate_lines_id_tenant_estimate_unique
  unique (id, tenant_id, estimate_id);
create index estimates_accepted_projects_idx
  on public.estimates (tenant_id, created_at desc, id desc)
  where status = 'accepted';

create view public.accepted_project_overview with (security_invoker = true) as
select
  e.id as estimate_id,
  e.tenant_id,
  e.client_id,
  e.number as estimate_number,
  e.title,
  e.created_at as accepted_at,
  e.conversion_destination,
  c.name as client_name,
  c.address as client_address,
  d.destination,
  d.target_id,
  w.id as work_order_id,
  w.kind as work_kind,
  w.status as work_status,
  w.responsible_user_id,
  w.work_team_id,
  w.planned_start_at,
  w.planned_end_at,
  w.actual_start_at,
  w.actual_end_at,
  sc.id as contract_id,
  sc.status as contract_status,
  sc.starts_on as contract_starts_on,
  sc.ends_on as contract_ends_on,
  sc.default_assigned_user_id as contract_responsible_user_id,
  case d.destination
    when 'work' then case w.status
      when 'scheduled' then 'planned'
      when 'in_progress' then 'in_progress'
      when 'completed' then 'completed'
      when 'canceled' then 'canceled'
      else 'pending'
    end
    when 'contract' then case sc.status
      when 'active' then 'in_progress'
      when 'paused' then 'in_progress'
      when 'expired' then 'completed'
      when 'canceled' then 'canceled'
      else 'pending'
    end
    else 'pending'
  end as project_status
from public.estimates e
join public.clients c on c.id = e.client_id and c.tenant_id = e.tenant_id
left join public.estimate_conversion_destinations d
  on d.estimate_id = e.id and d.tenant_id = e.tenant_id
left join public.work_orders w
  on d.destination = 'work' and w.id = d.target_id and w.tenant_id = d.tenant_id
left join public.service_contracts sc
  on d.destination = 'contract' and sc.id = d.target_id and sc.tenant_id = d.tenant_id
where e.status = 'accepted'
  and public.has_role(e.tenant_id, array['owner', 'admin', 'editor']::public.app_role[]);
revoke all on public.accepted_project_overview from public, anon;
grant select on public.accepted_project_overview to authenticated;

create table public.project_work_reports (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  estimate_id uuid not null,
  work_order_id uuid,
  visit_id uuid,
  report_date date not null,
  status text not null default 'draft' check (status in ('draft', 'confirmed')),
  revision integer not null default 1 check (revision > 0),
  confirmed_sequence bigint,
  hours numeric(8,2) not null default 0 check (hours between 0 and 10000),
  materials text not null default '' check (char_length(materials) <= 3000),
  notes text not null default '' check (char_length(notes) <= 5000),
  incidents text not null default '' check (char_length(incidents) <= 3000),
  next_steps text not null default '' check (char_length(next_steps) <= 3000),
  actor_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  confirmed_at timestamptz,
  unique (id, tenant_id, estimate_id),
  foreign key (estimate_id, tenant_id)
    references public.estimates (id, tenant_id) on delete restrict,
  foreign key (work_order_id, tenant_id)
    references public.work_orders (id, tenant_id) on delete restrict,
  foreign key (visit_id, tenant_id)
    references public.service_visits (id, tenant_id) on delete restrict,
  check ((status = 'draft' and confirmed_at is null and confirmed_sequence is null)
      or (status = 'confirmed' and confirmed_at is not null and confirmed_sequence > 0))
);
create index project_work_reports_estimate_idx
  on public.project_work_reports (tenant_id, estimate_id, confirmed_sequence desc nulls last, report_date desc);
create index project_work_reports_work_idx
  on public.project_work_reports (tenant_id, work_order_id, report_date desc)
  where work_order_id is not null;
create index project_work_reports_visit_idx
  on public.project_work_reports (tenant_id, visit_id)
  where visit_id is not null;
create unique index project_work_reports_visit_once_idx
  on public.project_work_reports (tenant_id, visit_id)
  where visit_id is not null;

create table public.project_work_report_lines (
  report_id uuid not null,
  tenant_id uuid not null,
  estimate_id uuid not null,
  estimate_line_id uuid not null,
  line_snapshot jsonb not null check (jsonb_typeof(line_snapshot) = 'object'),
  previous_percent numeric(5, 2) not null check (previous_percent between 0 and 100),
  progress_percent numeric(5, 2) not null check (progress_percent between 0 and 100),
  notes text not null default '' check (char_length(notes) <= 2000),
  correction_reason text not null default '' check (char_length(correction_reason) <= 1000),
  primary key (report_id, estimate_line_id),
  foreign key (report_id, tenant_id, estimate_id)
    references public.project_work_reports (id, tenant_id, estimate_id) on delete restrict,
  foreign key (estimate_line_id, tenant_id, estimate_id)
    references public.estimate_lines (id, tenant_id, estimate_id) on delete restrict
);
create index project_work_report_lines_latest_idx
  on public.project_work_report_lines (tenant_id, estimate_id, estimate_line_id, report_id);

create table public.project_work_report_writes (
  operation_id uuid primary key,
  tenant_id uuid not null,
  estimate_id uuid not null,
  report_id uuid not null,
  actor_id uuid not null,
  revision integer not null,
  created_at timestamptz not null default now(),
  foreign key (report_id, tenant_id, estimate_id)
    references public.project_work_reports (id, tenant_id, estimate_id) on delete restrict
);
create index project_work_report_writes_report_idx
  on public.project_work_report_writes (tenant_id, report_id, created_at desc);

create view public.project_progress_summary with (security_invoker = true) as
select latest.tenant_id, latest.estimate_id, latest.confirmed_sequence,
  jsonb_agg(jsonb_build_object(
    'estimate_line_id', lines.estimate_line_id,
    'progress_percent', lines.progress_percent
  ) order by lines.estimate_line_id) as lines
from (
  select distinct on (tenant_id, estimate_id)
    tenant_id, estimate_id, id, confirmed_sequence
  from public.project_work_reports
  where status = 'confirmed'
  order by tenant_id, estimate_id, confirmed_sequence desc
) latest
join public.project_work_report_lines lines
  on lines.report_id = latest.id and lines.tenant_id = latest.tenant_id
group by latest.tenant_id, latest.estimate_id, latest.confirmed_sequence;
revoke all on public.project_progress_summary from public, anon;
grant select on public.project_progress_summary to authenticated;

alter table public.project_work_reports enable row level security;
alter table public.project_work_report_lines enable row level security;
alter table public.project_work_report_writes enable row level security;
revoke all on public.project_work_reports, public.project_work_report_lines,
  public.project_work_report_writes from public, anon, authenticated;
grant select on public.project_work_reports, public.project_work_report_lines
  to authenticated, service_role;
grant select on public.project_work_report_writes to authenticated, service_role;
create policy project_work_reports_select on public.project_work_reports
  for select to authenticated using (
    public.has_role(tenant_id, array['owner', 'admin', 'editor']::public.app_role[])
    or (visit_id is not null and public.can_access_assigned_visit(tenant_id, visit_id))
  );
create policy project_work_report_lines_select on public.project_work_report_lines
  for select to authenticated using (
    exists (
      select 1 from public.project_work_reports r
      where r.id = project_work_report_lines.report_id
        and r.tenant_id = project_work_report_lines.tenant_id
        and r.estimate_id = project_work_report_lines.estimate_id
    )
  );
create policy project_work_report_writes_select on public.project_work_report_writes
  for select to authenticated using (
    public.has_role(tenant_id, array['owner', 'admin', 'editor']::public.app_role[])
  );

create function public.reject_confirmed_project_work_report_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status = 'confirmed' then
    raise exception 'Los partes confirmados son inmutables' using errcode = 'P0409';
  end if;
  return old;
end;
$$;
create trigger project_work_reports_immutable
  before update or delete on public.project_work_reports
  for each row execute function public.reject_confirmed_project_work_report_change();
create function public.reject_confirmed_project_work_report_line_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (
    select 1 from public.project_work_reports r
    where r.id = old.report_id and r.tenant_id = old.tenant_id
      and r.status = 'confirmed'
  ) then
    raise exception 'Las partidas de un parte confirmado son inmutables' using errcode = 'P0409';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger project_work_report_lines_immutable
  before update or delete on public.project_work_report_lines
  for each row execute function public.reject_confirmed_project_work_report_line_change();
revoke all on function public.reject_confirmed_project_work_report_change() from public, anon, authenticated;
revoke all on function public.reject_confirmed_project_work_report_line_change() from public, anon, authenticated;

create function public.save_project_work_report(
  p_tenant_id uuid,
  p_estimate_id uuid,
  p_report_id uuid,
  p_work_order_id uuid,
  p_visit_id uuid,
  p_report_date date,
  p_expected_revision integer,
  p_expected_progress_sequence bigint,
  p_status text,
  p_lines jsonb,
  p_hours numeric,
  p_materials text,
  p_notes text,
  p_incidents text,
  p_next_steps text,
  p_operation_id uuid
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  target public.estimates%rowtype;
  report public.project_work_reports%rowtype;
  prior public.project_work_report_writes%rowtype;
  current_sequence bigint;
  next_sequence bigint;
  item jsonb;
  source_line public.estimate_lines%rowtype;
  previous_value numeric(5,2);
  new_value numeric(5,2);
  clean_reason text;
  clean_notes text;
  line_count integer;
begin
  if p_tenant_id is null or p_estimate_id is null or p_report_date is null
     or p_expected_revision is null or p_expected_revision < 0
     or p_expected_progress_sequence is null or p_expected_progress_sequence < 0
     or p_operation_id is null or p_status is null or p_status not in ('draft', 'confirmed')
     or coalesce(jsonb_typeof(p_lines), '') <> 'array' or jsonb_array_length(p_lines) > 500
     or p_hours is null or p_hours not between 0 and 10000
     or char_length(coalesce(p_materials, '')) > 3000
     or char_length(coalesce(p_notes, '')) > 5000
     or char_length(coalesce(p_incidents, '')) > 3000
     or char_length(coalesce(p_next_steps, '')) > 3000 then
    raise exception 'Datos del parte inválidos' using errcode = '22023';
  end if;
  if (select auth.uid()) is null then
    raise exception 'Inicia sesión para guardar el parte' using errcode = '42501';
  end if;
  select * into target from public.estimates
  where id = p_estimate_id and tenant_id = p_tenant_id and status = 'accepted'
  for update;
  if not found then raise exception 'Presupuesto aceptado no encontrado' using errcode = 'P0002'; end if;

  select * into prior from public.project_work_report_writes where operation_id = p_operation_id;
  if found then
    if prior.tenant_id <> p_tenant_id or prior.estimate_id <> p_estimate_id
       or (p_report_id is not null and prior.report_id <> p_report_id)
       or prior.actor_id <> (select auth.uid()) then
      raise exception 'La clave de operación ya se usó con otros datos' using errcode = '23505';
    end if;
    return jsonb_build_object('id', prior.report_id, 'revision', prior.revision, 'replayed', true);
  end if;

  if not coalesce(public.has_role(p_tenant_id, array['owner', 'admin', 'editor']::public.app_role[]), false)
     and not coalesce((
       p_visit_id is not null
       and coalesce(public.can_access_assigned_visit(p_tenant_id, p_visit_id), false)
       and p_work_order_id is not null
       and exists (
         select 1 from public.service_visits v
         where v.id = p_visit_id and v.tenant_id = p_tenant_id
           and v.client_id = target.client_id
           and v.work_order_id is not distinct from p_work_order_id
       )
     ), false) then
    raise exception 'No tienes permiso para registrar este parte' using errcode = '42501';
  end if;
  if not coalesce(public.tenant_can_write(p_tenant_id), false) then
    raise exception 'La empresa no puede registrar partes de trabajo' using errcode = 'P0402';
  end if;
  if p_work_order_id is not null and not exists (
    select 1 from public.work_orders w where w.id = p_work_order_id
      and w.tenant_id = p_tenant_id and w.origin_estimate_id = p_estimate_id
  ) then
    raise exception 'El trabajo no pertenece al presupuesto' using errcode = '22023';
  end if;
  if p_visit_id is not null and not exists (
    select 1 from public.service_visits v where v.id = p_visit_id and v.tenant_id = p_tenant_id
      and v.client_id = target.client_id
      and v.work_order_id is not distinct from p_work_order_id
  ) then
    raise exception 'La visita no pertenece al trabajo' using errcode = '22023';
  end if;

  select coalesce(max(confirmed_sequence), 0) into current_sequence
  from public.project_work_reports
  where tenant_id = p_tenant_id and estimate_id = p_estimate_id and status = 'confirmed';

  if p_report_id is null then
    if p_expected_revision <> 0 then raise exception 'El parte ha cambiado' using errcode = 'P0409'; end if;
    insert into public.project_work_reports (
      tenant_id, estimate_id, work_order_id, visit_id, report_date, status, revision,
      confirmed_sequence, hours, materials, notes, incidents, next_steps, actor_id, confirmed_at
    ) values (
      p_tenant_id, p_estimate_id, p_work_order_id, p_visit_id, p_report_date, 'draft', 1,
      null, p_hours, coalesce(p_materials, ''), coalesce(p_notes, ''),
      coalesce(p_incidents, ''), coalesce(p_next_steps, ''),
      (select auth.uid()), null
    ) returning * into report;
  else
    select * into report from public.project_work_reports
    where id = p_report_id and tenant_id = p_tenant_id and estimate_id = p_estimate_id
    for update;
    if not found or report.status <> 'draft' or report.revision <> p_expected_revision then
      raise exception 'El borrador ha cambiado. Recárgalo antes de guardar' using errcode = 'P0409';
    end if;
    update public.project_work_reports set
      work_order_id = p_work_order_id,
      visit_id = p_visit_id,
      report_date = p_report_date,
      revision = revision + 1,
      hours = p_hours,
      materials = coalesce(p_materials, ''),
      notes = coalesce(p_notes, ''),
      incidents = coalesce(p_incidents, ''),
      next_steps = coalesce(p_next_steps, ''),
      actor_id = (select auth.uid()),
      updated_at = greatest(clock_timestamp(), updated_at + interval '1 microsecond')
    where id = p_report_id returning * into report;
  end if;

  if p_status = 'confirmed' and p_expected_progress_sequence <> current_sequence then
    raise exception 'El avance cambió desde que abriste el parte. Actualiza los porcentajes antes de confirmar.'
      using errcode = 'P0409';
  end if;

  select count(*) into line_count from public.estimate_lines
    where tenant_id = p_tenant_id and estimate_id = p_estimate_id;
  if jsonb_array_length(p_lines) <> line_count then
    raise exception 'Incluye todas las partidas del presupuesto' using errcode = '22023';
  end if;
  if line_count = 0 then
    raise exception 'El presupuesto no tiene partidas para registrar avance' using errcode = '22023';
  end if;
  if (select count(distinct value->>'lineId') from jsonb_array_elements(p_lines)) <> line_count then
    raise exception 'Hay partidas duplicadas en el parte' using errcode = '22023';
  end if;

  delete from public.project_work_report_lines where report_id = report.id and tenant_id = p_tenant_id;
  for item in select value from jsonb_array_elements(p_lines) loop
    select * into source_line from public.estimate_lines l
    where l.id = (item->>'lineId')::uuid and l.tenant_id = p_tenant_id
      and l.estimate_id = p_estimate_id;
    if not found then raise exception 'Una partida no pertenece al presupuesto' using errcode = '22023'; end if;
    new_value := (item->>'progressPercent')::numeric;
    clean_notes := coalesce(item->>'notes', '');
    clean_reason := coalesce(item->>'correctionReason', '');
    if new_value not between 0 and 100 or char_length(clean_notes) > 2000
       or char_length(clean_reason) > 1000 then
      raise exception 'El avance de una partida no es válido' using errcode = '22023';
    end if;
    select l.progress_percent into previous_value
    from public.project_work_report_lines l
    join public.project_work_reports r on r.id = l.report_id and r.tenant_id = l.tenant_id
    where r.tenant_id = p_tenant_id and r.estimate_id = p_estimate_id
      and l.estimate_line_id = source_line.id and r.status = 'confirmed'
    order by r.confirmed_sequence desc limit 1;
    previous_value := coalesce(previous_value, 0);
    if p_status = 'confirmed' and new_value < previous_value and btrim(clean_reason) = '' then
      raise exception 'Indica el motivo de cada corrección a la baja' using errcode = '22023';
    end if;
    insert into public.project_work_report_lines (
      report_id, tenant_id, estimate_id, estimate_line_id, line_snapshot,
      previous_percent, progress_percent, notes, correction_reason
    ) values (
      report.id, p_tenant_id, p_estimate_id, source_line.id,
      jsonb_build_object(
        'id', source_line.id, 'position', source_line.position,
        'description', source_line.description, 'kind', source_line.kind,
        'unit', source_line.unit, 'quantity', source_line.quantity
      ), previous_value, new_value, clean_notes, clean_reason
    );
  end loop;

  if p_status = 'confirmed' then
    next_sequence := current_sequence + 1;
    update public.project_work_reports set status = 'confirmed',
      confirmed_sequence = next_sequence, confirmed_at = clock_timestamp()
    where id = report.id returning * into report;
  end if;
  insert into public.project_work_report_writes (
    operation_id, tenant_id, estimate_id, report_id, actor_id, revision
  ) values (p_operation_id, p_tenant_id, p_estimate_id, report.id,
    (select auth.uid()), report.revision);
  return jsonb_build_object(
    'id', report.id, 'revision', report.revision,
    'progressSequence', report.confirmed_sequence, 'status', report.status, 'replayed', false
  );
end;
$$;
revoke all on function public.save_project_work_report(
  uuid, uuid, uuid, uuid, uuid, date, integer, bigint, text, jsonb,
  numeric, text, text, text, text, uuid
) from public, anon;
grant execute on function public.save_project_work_report(
  uuid, uuid, uuid, uuid, uuid, date, integer, bigint, text, jsonb,
  numeric, text, text, text, text, uuid
) to authenticated;
