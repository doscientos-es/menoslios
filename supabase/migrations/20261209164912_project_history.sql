-- Existing immutable events stay in their source tables. Store manual contacts
-- and changes whose source records only keep the current value.
create table public.project_history_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  estimate_id uuid not null,
  kind text not null default 'contact' check (kind in (
    'contact', 'estimate.email', 'estimate.followup', 'estimate.reminder',
    'expense.added', 'expense.changed', 'expense.removed',
    'invoice.reminder', 'invoice.draft_updated'
  )),
  occurred_at timestamptz not null default clock_timestamp(),
  actor_id uuid default auth.uid(),
  detail text not null default '' check (char_length(detail) <= 2000),
  channel text,
  invoice_id uuid,
  foreign key (estimate_id, tenant_id) references public.estimates (id, tenant_id) on delete cascade,
  check (case when kind = 'contact' then
    channel is not null and channel in ('phone', 'whatsapp', 'email', 'meeting', 'other')
    and btrim(detail) <> '' and actor_id is not null and invoice_id is null
  else channel is null end)
);
create index project_history_entries_project_idx on public.project_history_entries
  (tenant_id, estimate_id, occurred_at desc, id desc);

alter table public.project_history_entries enable row level security;
revoke all on public.project_history_entries from public, anon, authenticated;
grant select on public.project_history_entries to authenticated;
grant insert (id, tenant_id, estimate_id, occurred_at, detail, channel)
  on public.project_history_entries to authenticated;

create policy project_history_entries_select on public.project_history_entries
  for select to authenticated using (
    exists (
      select 1 from public.accepted_project_overview p
      where p.estimate_id = project_history_entries.estimate_id
        and p.tenant_id = project_history_entries.tenant_id
    ) and (
      kind not in ('expense.added', 'expense.changed', 'expense.removed')
      or public.has_role(tenant_id, array['owner', 'admin']::public.app_role[])
    )
  );

create policy project_history_entries_insert on public.project_history_entries
  for insert to authenticated with check (
    kind = 'contact'
    and actor_id = (select auth.uid())
    and occurred_at <= clock_timestamp() + interval '1 minute'
    and public.tenant_can_write(tenant_id)
    and exists (
      select 1 from public.accepted_project_overview p
      where p.estimate_id = project_history_entries.estimate_id
        and p.tenant_id = project_history_entries.tenant_id
    )
  );

create function app_private.capture_project_estimate_delivery()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.project_history_entries (tenant_id, estimate_id, kind, occurred_at, actor_id)
  select new.tenant_id, new.id, marker.kind, marker.new_at, auth.uid()
  from (values
    ('estimate.email', old.email_sent_at, new.email_sent_at),
    ('estimate.followup', old.followup_sent_at, new.followup_sent_at),
    ('estimate.reminder', old.reminder_sent_at, new.reminder_sent_at)
  ) marker(kind, old_at, new_at)
  where marker.new_at is not null and marker.new_at is distinct from marker.old_at;
  return new;
end;
$$;
revoke all on function app_private.capture_project_estimate_delivery() from public, anon, authenticated;
create trigger project_estimate_delivery_history
  after update of email_sent_at, followup_sent_at, reminder_sent_at on public.estimates
  for each row when (current_user in ('postgres', 'service_role'))
  execute function app_private.capture_project_estimate_delivery();

insert into public.project_history_entries (tenant_id, estimate_id, kind, occurred_at, actor_id)
select e.tenant_id, e.id, marker.kind, marker.sent_at, null
from public.estimates e
cross join lateral (values
  ('estimate.email', e.email_sent_at),
  ('estimate.followup', e.followup_sent_at),
  ('estimate.reminder', e.reminder_sent_at)
) marker(kind, sent_at)
where marker.sent_at is not null;

create function app_private.capture_project_expense()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  previous_project uuid;
  next_project uuid;
begin
  if tg_op <> 'INSERT' and old.kind = 'expense' then previous_project := old.estimate_id; end if;
  if tg_op <> 'DELETE' and new.kind = 'expense' then next_project := new.estimate_id; end if;

  if previous_project is not null and previous_project is distinct from next_project then
    insert into public.project_history_entries (tenant_id, estimate_id, kind, detail)
    select old.tenant_id, previous_project, 'expense.removed', old.concept
    from public.estimates where id = previous_project and tenant_id = old.tenant_id;
  end if;

  if next_project is not null then
    if next_project is distinct from previous_project then
      insert into public.project_history_entries (tenant_id, estimate_id, kind, detail)
      values (new.tenant_id, next_project, 'expense.added', new.concept);
    elsif row(old.entry_date, old.concept, old.category, old.amount_cents, old.vat_rate, old.vat_breakdown)
          is distinct from
          row(new.entry_date, new.concept, new.category, new.amount_cents, new.vat_rate, new.vat_breakdown) then
      insert into public.project_history_entries (tenant_id, estimate_id, kind, detail)
      values (
        new.tenant_id, next_project, 'expense.changed',
        concat_ws(' · ', new.concept, nullif(concat_ws(', ',
          case when old.concept is distinct from new.concept then 'concepto' end,
          case when old.entry_date is distinct from new.entry_date then 'fecha' end,
          case when old.category is distinct from new.category then 'categoría' end,
          case when old.amount_cents is distinct from new.amount_cents then 'importe' end,
          case when row(old.vat_rate, old.vat_breakdown) is distinct from row(new.vat_rate, new.vat_breakdown)
            then 'IVA' end
        ), ''))
      );
    end if;
  end if;
  return null;
end;
$$;
revoke all on function app_private.capture_project_expense() from public, anon, authenticated;
create trigger project_expense_history
  after insert or update or delete on public.ledger_entries
  for each row execute function app_private.capture_project_expense();

insert into public.project_history_entries (tenant_id, estimate_id, kind, occurred_at, actor_id, detail)
select l.tenant_id, l.estimate_id, 'expense.added', l.created_at, null, l.concept
from public.ledger_entries l where l.estimate_id is not null and l.kind = 'expense';

-- Keep the previous reminder when the sender replaces its latest-send marker.
create function app_private.archive_project_invoice_reminder()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  project_id uuid := new.estimate_id;
begin
  if project_id is null and new.work_extra_id is not null then
    select w.origin_estimate_id into project_id
    from public.work_order_extras e
    join public.work_orders w on w.tenant_id = e.tenant_id and w.id = e.work_order_id
    where e.tenant_id = new.tenant_id and e.id = new.work_extra_id;
  elsif project_id is null and new.contract_period_id is not null then
    select c.origin_estimate_id into project_id
    from public.contract_billing_periods b
    join public.service_contracts c on c.tenant_id = b.tenant_id and c.id = b.contract_id
    where b.tenant_id = new.tenant_id and b.id = new.contract_period_id;
  end if;
  if project_id is not null then
    insert into public.project_history_entries (tenant_id, estimate_id, kind, occurred_at, detail, invoice_id)
    values (new.tenant_id, project_id, 'invoice.reminder', old.last_reminder_at, new.number, new.id);
  end if;
  return new;
end;
$$;
revoke all on function app_private.archive_project_invoice_reminder() from public, anon, authenticated;
create trigger project_invoice_reminder_history
  after update of last_reminder_at on public.invoices
  for each row when (old.last_reminder_at is not null
    and old.last_reminder_at is distinct from new.last_reminder_at
    and current_user in ('postgres', 'service_role'))
  execute function app_private.archive_project_invoice_reminder();

create function app_private.capture_project_invoice_draft_edit()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  project_id uuid;
begin
  case tg_table_name
    when 'invoice_milestone_drafts' then project_id := new.estimate_id;
    when 'invoice_work_extra_drafts' then
      select w.origin_estimate_id into project_id from public.work_orders w
      where w.tenant_id = new.tenant_id and w.id = new.work_order_id;
    when 'invoice_contract_period_drafts' then
      select c.origin_estimate_id into project_id from public.service_contracts c
      where c.tenant_id = new.tenant_id and c.id = new.contract_id;
  end case;
  if project_id is not null then
    insert into public.project_history_entries (tenant_id, estimate_id, kind, detail)
    values (new.tenant_id, project_id, 'invoice.draft_updated',
      concat_ws(' · ', new.concept, concat_ws(', ',
        case when old.concept is distinct from new.concept then 'concepto' end,
        case when old.total_cents is distinct from new.total_cents then 'importe' end,
        case when old.vat_rate is distinct from new.vat_rate then 'IVA' end,
        case when old.due_date is distinct from new.due_date then 'vencimiento' end
      )));
  end if;
  return new;
end;
$$;
revoke all on function app_private.capture_project_invoice_draft_edit() from public, anon, authenticated;
do $$
declare
  draft_table text;
begin
  foreach draft_table in array array['invoice_milestone_drafts', 'invoice_work_extra_drafts', 'invoice_contract_period_drafts'] loop
    execute format(
      $trigger$create trigger project_invoice_draft_history
        after update of concept, total_cents, vat_rate, due_date on public.%I
        for each row when (new.status = 'draft' and
          (old.concept, old.total_cents, old.vat_rate, old.due_date) is distinct from
          (new.concept, new.total_cents, new.vat_rate, new.due_date))
        execute function app_private.capture_project_invoice_draft_edit()$trigger$,
      draft_table
    );
  end loop;
end;
$$;

create index service_contracts_project_origin_idx
  on public.service_contracts (tenant_id, origin_estimate_id) where origin_estimate_id is not null;
create index project_work_report_writes_project_idx
  on public.project_work_report_writes (tenant_id, estimate_id);
create index invoice_work_extra_drafts_project_history_idx
  on public.invoice_work_extra_drafts (tenant_id, work_order_id);
create index invoice_contract_period_drafts_project_history_idx
  on public.invoice_contract_period_drafts (tenant_id, contract_id);

-- A single cursor orders all sources together. Use the caller's permissions
-- throughout, including column grants on delivery tables and RLS on finances.
create function public.list_project_history(
  p_tenant_id uuid, p_estimate_id uuid, p_category text default null,
  p_before_at timestamptz default null, p_before_id text default null
) returns table (
  event_id text, occurred_at timestamptz, category text, kind text,
  detail text, actor_id uuid, channel text, invoice_id uuid,
  previous_state text, next_state text
)
language sql stable security invoker set search_path = ''
begin atomic
  with project as materialized (
    select e.id, e.tenant_id, e.number, e.created_at, e.responded_at, e.responded_by, e.viewed_at
    from public.accepted_project_overview p
    join public.estimates e on e.id = p.estimate_id and e.tenant_id = p.tenant_id
    where p.tenant_id = p_tenant_id and p.estimate_id = p_estimate_id
  ), works as (
    select w.id, w.tenant_id
    from project p join public.work_orders w on w.tenant_id = p.tenant_id and w.origin_estimate_id = p.id
  ), contracts as (
    select c.id, c.tenant_id
    from project p join public.service_contracts c on c.tenant_id = p.tenant_id and c.origin_estimate_id = p.id
  ), visits as materialized (
    select v.id, v.tenant_id, v.title
    from works w join public.service_visits v on v.tenant_id = w.tenant_id and v.work_order_id = w.id
    union
    select v.id, v.tenant_id, v.title
    from contracts c join public.service_visits v on v.tenant_id = c.tenant_id and v.contract_id = c.id
  ), report_versions as (
    select r.id, r.tenant_id, v.title
    from visits v join public.service_visit_report_versions r on r.tenant_id = v.tenant_id and r.visit_id = v.id
  ), extras as (
    select e.id, e.tenant_id, e.description, e.proposed_at, e.proposed_by
    from works w join public.work_order_extras e on e.tenant_id = w.tenant_id and e.work_order_id = w.id
  ), periods as (
    select b.id, b.tenant_id
    from contracts c join public.contract_billing_periods b on b.tenant_id = c.tenant_id and b.contract_id = c.id
  ), allocations as (
    select x.id, x.tenant_id, x.ledger_entry_id, x.created_at, x.reversal_of
    from works w join public.ledger_expense_allocations x on x.tenant_id = w.tenant_id and x.work_order_id = w.id
    union all
    select x.id, x.tenant_id, x.ledger_entry_id, x.created_at, x.reversal_of
    from contracts c join public.ledger_expense_allocations x on x.tenant_id = c.tenant_id and x.contract_id = c.id
  ), invoice_ids as (
    select i.id, i.tenant_id from project p
      join public.invoices i on i.tenant_id = p.tenant_id and i.estimate_id = p.id
    union
    select i.id, i.tenant_id from extras e
      join public.invoices i on i.tenant_id = e.tenant_id and i.work_extra_id = e.id
    union
    select i.id, i.tenant_id from periods b
      join public.invoices i on i.tenant_id = b.tenant_id and i.contract_period_id = b.id
  ), invoices as materialized (
    select i.id, i.tenant_id, i.number, i.created_at, i.last_reminder_at
    from invoice_ids x join public.invoices i on i.id = x.id and i.tenant_id = x.tenant_id
  ), events(event_id, occurred_at, category, kind, detail, actor_id, channel, invoice_id, previous_state, next_state) as (
    select 'entry:' || h.id, h.occurred_at,
      case when h.kind like 'expense.%' or h.kind = 'invoice.draft_updated'
        then 'change' else 'communication' end,
      h.kind, h.detail, h.actor_id,
      coalesce(h.channel, case when h.kind like 'estimate.%' or h.kind = 'invoice.reminder' then 'email' end),
      h.invoice_id, null::text, null::text
    from project p join public.project_history_entries h on h.tenant_id = p.tenant_id and h.estimate_id = p.id
    union all
    select 'estimate.created:' || p.id, p.created_at, 'change', 'estimate.created', p.number, null, null, null, null, null
    from project p
    union all
    select 'estimate.accepted:' || p.id, coalesce(a.accepted_at, p.responded_at),
      case when a.estimate_id is null then 'communication' else 'change' end, 'estimate.accepted',
      coalesce(a.accepted_by, p.responded_by, p.number), a.recorded_by, null, null, null, null
    from project p left join public.estimate_manual_acceptances a on a.tenant_id = p.tenant_id and a.estimate_id = p.id
    where coalesce(a.accepted_at, p.responded_at) is not null
    union all
    select 'estimate.viewed:' || p.id, p.viewed_at, 'communication', 'estimate.viewed', p.number, null, null, null, null, null
    from project p where p.viewed_at is not null
    union all
    select 'estimate.request:' || r.id, r.created_at, 'communication', 'estimate.request',
      r.requester_name || ' · ' || r.message, null, null, null, null, null
    from project p join public.estimate_change_requests r on r.tenant_id = p.tenant_id and r.estimate_id = p.id
    union all
    select 'estimate.request_reviewed:' || r.id, r.reviewed_at, 'change', 'estimate.request_reviewed',
      r.requester_name, r.reviewed_by, null, null, null, null
    from project p join public.estimate_change_requests r on r.tenant_id = p.tenant_id and r.estimate_id = p.id
    where r.reviewed_at is not null
    union all
    select 'work:' || e.id, e.occurred_at, 'change', 'work.' || e.kind,
      case when e.kind = 'plan_changed' then nullif(concat_ws(', ',
        case when e.payload#>'{before,responsible_user_id}' is distinct from e.payload#>'{after,responsible_user_id}' then 'Responsable' end,
        case when e.payload#>'{before,work_team_id}' is distinct from e.payload#>'{after,work_team_id}' then 'Equipo' end,
        case when e.payload#>'{before,planned_end_at}' is distinct from e.payload#>'{after,planned_end_at}' then 'Fin previsto' end,
        case when e.payload#>'{before,description}' is distinct from e.payload#>'{after,description}' then 'Descripción' end
      ), '') else coalesce(e.payload#>>'{request,title}', e.payload->>'title') end,
      e.actor_id, null, null,
      case e.kind when 'status_changed' then e.payload->>'from'
        when 'plan_changed' then e.payload#>>'{before,planned_start_at}' end,
      case e.kind when 'status_changed' then e.payload->>'to'
        when 'task_status_changed' then e.payload#>>'{result,status}'
        when 'plan_changed' then e.payload#>>'{after,planned_start_at}' end
    from works w join public.work_order_events e on e.tenant_id = w.tenant_id and e.work_order_id = w.id
    union all
    select 'contract:' || e.id, e.occurred_at,
      case when e.kind in ('signed', 'signed_document_attached') then 'communication' else 'change' end,
      'contract.' || e.kind, null, e.actor_id, null, null, e.payload->>'from', e.payload->>'to'
    from contracts c join public.service_contract_events e on e.tenant_id = c.tenant_id and e.contract_id = c.id
    union all
    select 'visit:' || e.id, e.occurred_at, 'change', 'visit.' || e.kind,
      concat_ws(' · ', v.title, nullif(e.payload->>'reason', '')), e.actor_id, null, null,
      case e.kind when 'status_changed' then e.payload->>'from'
        when 'schedule_changed' then e.payload#>>'{from,start}' end,
      case e.kind when 'status_changed' then e.payload->>'to'
        when 'schedule_changed' then e.payload#>>'{to,start}' end
    from visits v join public.service_visit_events e on e.tenant_id = v.tenant_id and e.visit_id = v.id
    union all
    select 'visit.response:' || a.id, a.responded_at, 'communication', 'visit.response.' || a.response,
      v.title, null, null, null, null, null
    from visits v join public.visit_appointment_links a on a.tenant_id = v.tenant_id and a.visit_id = v.id
    where a.responded_at is not null
    union all
    select 'report:' || w.operation_id, w.created_at, 'change',
      case when r.status = 'confirmed' and r.revision = w.revision then 'report.confirmed'
        when w.revision = 1 then 'report.created' else 'report.updated' end,
      to_char(r.report_date, 'DD/MM/YYYY'), w.actor_id, null, null, null, null
    from project p join public.project_work_report_writes w on w.tenant_id = p.tenant_id and w.estimate_id = p.id
    join public.project_work_reports r on r.tenant_id = w.tenant_id and r.estimate_id = w.estimate_id and r.id = w.report_id
    union all
    select 'report.email:' || d.id, d.sent_at, 'communication', 'report.email',
      r.title || ' · ' || d.recipient_email, null, 'email', null, null, null
    from report_versions r join public.service_visit_report_email_deliveries d
      on d.tenant_id = r.tenant_id and d.report_version_id = r.id
    where d.sent_at is not null
    union all
    select 'report.delivery:' || e.event_id, e.occurred_at, 'communication', 'report.' || e.event_type,
      r.title || ' · ' || e.recipient_email, null, 'email', null, null, null
    from report_versions r join public.service_visit_report_email_deliveries d
      on d.tenant_id = r.tenant_id and d.report_version_id = r.id
    join public.service_visit_report_email_provider_events e
      on e.provider_message_id = d.provider_message_id and lower(e.recipient_email) = lower(d.recipient_email)
    union all
    select 'extra:' || e.id, e.proposed_at, 'change', 'extra.proposed',
      e.description, e.proposed_by, null, null, null, null from extras e
    union all
    select 'extra.decision:' || d.id, d.decided_at, 'communication', 'extra.' || d.decision,
      e.description || ' · ' || d.customer_name, d.decided_by, null, null, null, null
    from extras e join public.work_extra_decisions d on d.tenant_id = e.tenant_id and d.extra_id = e.id
    union all
    select 'invoice.draft:' || d.id, d.created_at, 'change', 'invoice.draft',
      d.concept, null, null, null, null, null
    from project p join public.invoice_milestone_drafts d on d.tenant_id = p.tenant_id and d.estimate_id = p.id
    union all
    select 'invoice.extra_draft:' || d.id, d.created_at, 'change', 'invoice.draft',
      d.concept, null, null, null, null, null
    from works w join public.invoice_work_extra_drafts d on d.tenant_id = w.tenant_id and d.work_order_id = w.id
    union all
    select 'invoice.period_draft:' || d.id, d.created_at, 'change', 'invoice.draft',
      d.concept, null, null, null, null, null
    from contracts c join public.invoice_contract_period_drafts d on d.tenant_id = c.tenant_id and d.contract_id = c.id
    union all
    select 'invoice:' || i.id, i.created_at, 'change', 'invoice.issued', i.number, null, null, i.id, null, null
    from invoices i
    union all
    select 'invoice.delivery:' || d.id, d.happened_at, 'communication', 'invoice.email',
      concat_ws(' · ', i.number, d.recipient_email), null, 'email', i.id, null, null
    from invoices i join public.invoice_delivery_events d on d.tenant_id = i.tenant_id and d.invoice_id = i.id
    union all
    select 'invoice.reminder:' || i.id, i.last_reminder_at, 'communication', 'invoice.reminder',
      i.number, null, 'email', i.id, null, null
    from invoices i where i.last_reminder_at is not null
    union all
    select 'payment:' || x.id, x.created_at, 'change', 'invoice.paid', i.number, null, null, i.id, null, null
    from invoices i join public.invoice_payment_operations x on x.tenant_id = i.tenant_id and x.invoice_id = i.id
    union all
    select 'refund:' || x.id, x.created_at, 'change', 'invoice.refunded', i.number, null, null, i.id, null, null
    from invoices i join public.invoice_payment_refunds x on x.tenant_id = i.tenant_id and x.invoice_id = i.id
    union all
    select 'work.cost:' || x.id, x.created_at, 'change',
      case when x.reversal_of is null then 'cost.added' else 'cost.reversed' end,
      x.description, x.created_by, null, null, null, null
    from works w join public.work_cost_entries x on x.tenant_id = w.tenant_id and x.work_order_id = w.id
    union all
    select 'contract.cost:' || x.id, x.created_at, 'change',
      case when x.reversal_of is null then 'cost.added' else 'cost.reversed' end,
      x.description, x.created_by, null, null, null, null
    from contracts c join public.contract_cost_entries x on x.tenant_id = c.tenant_id and x.contract_id = c.id
    union all
    select 'expense.allocation:' || x.id, x.created_at, 'change',
      case when x.reversal_of is null then 'expense.allocated' else 'expense.allocation_reversed' end,
      l.concept, null, null, null, null, null
    from allocations x join public.ledger_entries l on l.tenant_id = x.tenant_id and l.id = x.ledger_entry_id
  )
  select e.event_id, e.occurred_at, e.category, e.kind, e.detail,
    e.actor_id, e.channel, e.invoice_id, e.previous_state, e.next_state
  from events e
  where (p_category is null or e.category = p_category)
    and (p_before_at is null or (e.occurred_at, e.event_id) < (p_before_at, p_before_id))
  order by e.occurred_at desc, e.event_id desc
  limit 21;
end;
revoke all on function public.list_project_history(uuid, uuid, text, timestamptz, text)
  from public, anon;
grant execute on function public.list_project_history(uuid, uuid, text, timestamptz, text)
  to authenticated;
