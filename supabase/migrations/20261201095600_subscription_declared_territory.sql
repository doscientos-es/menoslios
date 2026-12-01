-- The declaration describes the subscription recipient. It does not change tax rates.
alter table public.subscription_billing_profiles
  add column declared_territory text
    check (declared_territory in ('mainland', 'balearic', 'canary', 'ceuta', 'melilla'));

create or replace function app_private.subscription_tax_decision(p_tenant uuid, p_postal text, p_vat integer)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('detected', d.detected, 'declared', p.declared_territory,
    'override', o.territory, 'territory', coalesce(o.territory, d.detected),
    'status', case
      when o.territory is not null and o.territory <> d.detected then 'review'
      when p.declared_territory is not null and p.declared_territory <> d.detected then 'review'
      when d.detected = 'review' then 'review'
      when d.detected in ('canary', 'ceuta', 'melilla') then 'outside_iva'
      when p_vat is distinct from 21 then 'review'
      else 'ready' end)
  from (select app_private.spanish_subscription_territory(p_postal) as detected) d
  left join public.subscription_billing_profiles p on p.tenant_id = p_tenant and p.postal_code = btrim(p_postal)
  left join app_private.subscription_tax_overrides o on o.tenant_id = p_tenant and o.postal_code = btrim(p_postal);
$$;

-- Keep the existing invoice recipient snapshot and Edge preflight contract identical.
-- The reservation's existing territory guard above still checks the saved declaration.
create or replace function app_private.capture_subscription_invoice_recipient()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('app.abaco_invoice_reservation', true) is distinct from new.merchant_order then
    return new;
  end if;
  insert into app_private.subscription_invoice_handoffs(payment_id, recipient)
  select new.id, to_jsonb(profile) - 'tenant_id' - 'declared_territory'
    from public.subscription_billing_profiles profile where profile.tenant_id = new.tenant_id;
  return new;
end;
$$;

notify pgrst, 'reload schema';
