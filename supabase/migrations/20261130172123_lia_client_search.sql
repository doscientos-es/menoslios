-- Fresh, accent-insensitive client lookup for Lía, using the caller's RLS.
-- Do not search client_contacts: those people are not independent billing recipients.
create function public.search_lia_clients(
  p_tenant_id uuid,
  p_query text,
  p_record_id uuid default null
) returns table (
  id uuid,
  name text,
  tax_id text,
  email text,
  phone text,
  address text,
  billing_address text,
  notes text,
  notes_truncated boolean
)
language sql stable security invoker set search_path = ''
as $$
  with search as (
    select
      coalesce(p_query, '') !~ '[^[:space:]]' as is_blank,
      btrim(regexp_replace(
        lower(regexp_replace(normalize(left(coalesce(p_query, ''), 120), NFD), U&'[\0300-\036F]', '', 'g')),
        '[^[:alnum:]]+', ' ', 'g'
      )) as words
  ), tokens as (
    select is_blank, words, array(
      select '%' || term.word || '%'
      from unnest(string_to_array(words, ' ')) as term(word)
    ) as patterns
    from search
  )
  select c.id, c.name, c.tax_id, c.email, c.phone, c.address, c.billing_address,
    left(c.notes, 500), char_length(c.notes) > 500
  from public.clients c
  cross join tokens s
  where c.tenant_id = p_tenant_id
    and c.archived_at is null
    -- The browser's session maps a legacy owner to an admin.
    and (select public.has_role(p_tenant_id, array['admin', 'owner']::public.app_role[]))
    and (p_record_id is null or c.id = p_record_id)
    and (
      s.is_blank or (
        s.words <> '' and regexp_replace(lower(regexp_replace(normalize(
          concat_ws(' ', c.name, c.tax_id, c.email, c.phone, c.address), NFD
        ), U&'[\0300-\036F]', '', 'g')), '[^[:alnum:]]+', ' ', 'g') like all(s.patterns)
      )
    )
  order by c.name, c.id
  limit 11
$$;

revoke all on function public.search_lia_clients(uuid, text, uuid) from public, anon;
grant execute on function public.search_lia_clients(uuid, text, uuid) to authenticated;
