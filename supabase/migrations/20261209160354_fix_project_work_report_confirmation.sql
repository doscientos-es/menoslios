-- A BEFORE UPDATE trigger must return NEW for permitted changes to a draft.
create or replace function public.reject_confirmed_project_work_report_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status = 'confirmed' then
    raise exception 'Los partes confirmados son inmutables' using errcode = 'P0409';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
