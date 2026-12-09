-- NULL retains the exact factory acceptance milestone on historical plans.
-- An explicit false always overrides that compatibility rule; arbitrary prose is never parsed.
alter table public.estimate_milestones add column invoice_on_acceptance boolean;
comment on column public.estimate_milestones.invoice_on_acceptance is
  'Issue automatically at acceptance. NULL only recognizes the legacy factory label Señal a la aceptación.';

-- Keep the trigger in the immutable publication, including custom payment labels.
alter function public.estimate_publication_snapshot(uuid)
  rename to estimate_publication_snapshot_before_invoice_trigger;
create function public.estimate_publication_snapshot(p_estimate_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare captured jsonb;
declare milestones jsonb;
begin
  captured := public.estimate_publication_snapshot_before_invoice_trigger(p_estimate_id);
  if captured is null then return null; end if;
  select coalesce(jsonb_agg(item || jsonb_build_object('invoice_on_acceptance',
    coalesce(m.invoice_on_acceptance, m.label = 'Señal a la aceptación')) order by ordinal), '[]'::jsonb)
    into milestones
    from jsonb_array_elements(captured #> '{estimate,estimate_milestones}')
      with ordinality as entries(item, ordinal)
    join public.estimate_milestones m on m.id = (item->>'id')::uuid
      and m.estimate_id = p_estimate_id
      and m.tenant_id = (captured #>> '{estimate,tenant_id}')::uuid;
  return jsonb_set(captured, '{estimate,estimate_milestones}', milestones);
end;
$$;
revoke all on function public.estimate_publication_snapshot(uuid),
  public.estimate_publication_snapshot_before_invoice_trigger(uuid) from public, anon, authenticated;

-- Both public and office acceptance use this existing transaction. No browser,
-- cron or client invoice permission is needed to finish the agreed automation.
create or replace function public.prepare_first_invoice_draft_on_acceptance() returns trigger
language plpgsql security definer set search_path = '' as $$
declare selected record;
declare draft public.invoice_milestone_drafts%rowtype;
declare draft_id uuid;
declare invoice_id uuid;
declare operation_id uuid;
begin
  if not (old.status = 'sent' and new.status = 'accepted'
      and old.responded_at is null and new.responded_at is not null) then return new; end if;
  if new.conversion_destination = 'contract' then return new; end if;
  if (select sum(m.percent) from public.estimate_milestones m
      where m.estimate_id = new.id and m.tenant_id = new.tenant_id) > 100 then
    raise exception 'El reparto de pagos supera el importe del presupuesto' using errcode = 'P0409';
  end if;
  for selected in select m.id,
      coalesce(m.invoice_on_acceptance, m.label = 'Señal a la aceptación') as issue_on_acceptance
    from public.estimate_milestones m
    where m.estimate_id = new.id and m.tenant_id = new.tenant_id
    order by m.position, m.id
  loop
    -- Preserve zero-value acceptance without promoting the next positive payment.
    begin
      draft_id := public.build_invoice_milestone_draft(new.tenant_id, new.id, selected.id);
    exception when sqlstate 'P0410' then continue;
    end;
    select * into strict draft from public.invoice_milestone_drafts
      where id = draft_id and tenant_id = new.tenant_id for update;
    if selected.issue_on_acceptance then
      operation_id := gen_random_uuid();
      -- Existing invoice triggers assign the legal number and immutable snapshot.
      insert into public.invoices (
        tenant_id, estimate_id, milestone_id, issue_operation_id, client_id,
        concept, total_cents, vat_rate, status, issued_at, due_date
      ) values (
        draft.tenant_id, draft.estimate_id, draft.milestone_id, operation_id, draft.client_id,
        draft.concept, draft.total_cents, draft.vat_rate, 'issued', current_date, current_date + 15
      ) returning id into invoice_id;
      update public.invoice_milestone_drafts
        set status = 'issued', issued_invoice_id = invoice_id, issue_operation_id = operation_id,
          due_date = current_date + 15, updated_at = clock_timestamp()
        where id = draft.id;
    else
      update public.invoice_milestone_drafts set due_date = null, updated_at = clock_timestamp()
        where id = draft.id;
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function public.prepare_first_invoice_draft_on_acceptance() from public, anon, authenticated;
