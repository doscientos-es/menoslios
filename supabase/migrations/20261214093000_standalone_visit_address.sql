-- Capture the operational client address only for new standalone visits without a centre.
-- This does not backfill historical visits, copy billing data or create service locations.
alter table public.service_visits add column service_address_snapshot text;

create function public.snapshot_standalone_visit_address()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.location_id is null and new.work_order_id is null and new.contract_id is null then
    select nullif(btrim(c.address), '') into new.service_address_snapshot
      from public.clients c
      where c.id = new.client_id and c.tenant_id = new.tenant_id and c.archived_at is null;
  else
    new.service_address_snapshot := null;
  end if;
  return new;
end;
$$;
revoke all on function public.snapshot_standalone_visit_address() from public, anon, authenticated;
create trigger service_visits_snapshot_standalone_address
  before insert on public.service_visits
  for each row execute function public.snapshot_standalone_visit_address();

-- Change only the address projection. Earlier migrations also update these bodies
-- in place (including the admin personal agenda), so retain the installed versions.
do $migration$
declare
  target regprocedure;
  definition text;
  anchor constant text := 'coalesce(l.address, '''')';
  replacement constant text := $address$case when v.location_id is null
        then coalesce(v.service_address_snapshot, '') else coalesce(l.address, '') end$address$;
begin
  foreach target in array array[
    'public.list_office_visits(uuid,date,date,uuid,integer)'::regprocedure,
    'public.my_assigned_visits(uuid,date,date)'::regprocedure
  ]
  loop
    definition := pg_catalog.pg_get_functiondef(target);
    if cardinality(pg_catalog.string_to_array(definition, anchor)) <> 2 then
      raise exception 'Unexpected address projection in %; review this migration', target;
    end if;
    execute pg_catalog.replace(definition, anchor, replacement);
  end loop;
end
$migration$;
