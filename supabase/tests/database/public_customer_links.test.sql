begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into public.tenants (id, name) values
  ('5c000000-0000-4000-8000-000000000001', 'Empresa enlaces'),
  ('5c000000-0000-4000-8000-000000000002', 'Otra empresa');
insert into public.clients (id, tenant_id, name) values
  ('5c000000-0000-4000-8000-000000000003',
   '5c000000-0000-4000-8000-000000000001', 'Cliente enlaces');
insert into public.estimates (
  id, tenant_id, client_id, title, status, valid_until, automatic_contract,
  conversion_destination
) values (
  '5c000000-0000-4000-8000-000000000004',
  '5c000000-0000-4000-8000-000000000001',
  '5c000000-0000-4000-8000-000000000003', 'Servicio', 'draft', current_date + 30,
  false, 'work'
);
insert into public.estimate_milestones (id, tenant_id, estimate_id, label, percent) values (
  '5c000000-0000-4000-8000-000000000005',
  '5c000000-0000-4000-8000-000000000001',
  '5c000000-0000-4000-8000-000000000004', 'Final', 100
);
update public.estimates set status = 'sent'
  where id = '5c000000-0000-4000-8000-000000000004';
insert into public.invoices (
  id, tenant_id, estimate_id, milestone_id, client_id, concept,
  total_cents, vat_rate, due_date, document_snapshot
) values (
  '5c000000-0000-4000-8000-000000000006',
  '5c000000-0000-4000-8000-000000000001',
  '5c000000-0000-4000-8000-000000000004',
  '5c000000-0000-4000-8000-000000000005',
  '5c000000-0000-4000-8000-000000000003', 'Servicio', 12100, 21,
  current_date + 15, '{"issuer":{"name":"Empresa enlaces"},"client":{"name":"Cliente enlaces"}}'
);
insert into auth.users (id, email) values
  ('5c000000-0000-4000-8000-000000000007', 'owner-public-links@example.test'),
  ('5c000000-0000-4000-8000-000000000008', 'tech-public-links@example.test'),
  ('5c000000-0000-4000-8000-000000000009', 'other-public-links@example.test');
insert into public.memberships (tenant_id, user_id, role) values
  ('5c000000-0000-4000-8000-000000000001',
   '5c000000-0000-4000-8000-000000000007', 'owner'),
  ('5c000000-0000-4000-8000-000000000001',
   '5c000000-0000-4000-8000-000000000008', 'technician'),
  ('5c000000-0000-4000-8000-000000000002',
   '5c000000-0000-4000-8000-000000000009', 'owner');

set local role service_role;
select set_config('test.request_id', (public.create_public_estimate_change_request(
  '5c000000-0000-4000-8000-000000000001',
  '5c000000-0000-4000-8000-000000000004',
  (select public_token from public.estimates
   where id = '5c000000-0000-4000-8000-000000000004'),
  '5c000000-0000-4000-8000-000000000010', 'Cliente enlaces', 'Cambiar fecha de inicio'
))->>'id', true);
select is((public.create_public_estimate_change_request(
  '5c000000-0000-4000-8000-000000000001',
  '5c000000-0000-4000-8000-000000000004',
  (select public_token from public.estimates
   where id = '5c000000-0000-4000-8000-000000000004'),
  '5c000000-0000-4000-8000-000000000010', 'Cliente enlaces', 'Cambiar fecha de inicio'
))->>'created', 'false', 'Retrying the same customer request is idempotent');
select ok(current_setting('test.request_id')::uuid is not null,
  'A valid customer request is persisted');
select throws_ok($$update public.estimates set status = 'accepted'
  where id = '5c000000-0000-4000-8000-000000000004'$$,
  'P0409', 'Resuelve la solicitud de cambios antes de responder al presupuesto',
  'An estimate cannot be answered while a change request is pending');
reset role;

set local role authenticated;
set local request.jwt.claim.sub = '5c000000-0000-4000-8000-000000000008';
select is((select count(*) from public.estimate_change_requests), 0::bigint,
  'A technician cannot read customer change requests');
select throws_ok($$select public.resolve_estimate_change_request(
  '5c000000-0000-4000-8000-000000000001', current_setting('test.request_id')::uuid)$$,
  '42501', 'No tienes permiso para resolver solicitudes de cambios',
  'A technician cannot resolve a change request');
set local request.jwt.claim.sub = '5c000000-0000-4000-8000-000000000009';
select is((select count(*) from public.estimate_change_requests), 0::bigint,
  'A different company cannot read customer change requests');
set local request.jwt.claim.sub = '5c000000-0000-4000-8000-000000000007';
select is(public.resolve_estimate_change_request(
  '5c000000-0000-4000-8000-000000000001', current_setting('test.request_id')::uuid),
  true, 'An owner can resolve a customer change request');
select ok((select reviewed_at is not null and reviewed_by =
  '5c000000-0000-4000-8000-000000000007'::uuid
  from public.estimate_change_requests
  where id = current_setting('test.request_id')::uuid),
  'Resolution records reviewer and time');
set local role service_role;
select lives_ok($$update public.estimates set status = 'rejected'
  where id = '5c000000-0000-4000-8000-000000000004'$$,
  'Estimate response is allowed after review');
set local role authenticated;

select set_config('test.invoice_expiry', (now() + interval '7 days')::text, true);
select set_config('test.invoice_link_id', public.create_invoice_public_link(
  '5c000000-0000-4000-8000-000000000001',
  '5c000000-0000-4000-8000-000000000006', repeat('a', 64),
  current_setting('test.invoice_expiry')::timestamptz,
  '5c000000-0000-4000-8000-000000000011')::text, true);
select isnt((select token_hash from public.invoice_public_links
  where id = current_setting('test.invoice_link_id')::uuid), repeat('a', 64),
  'Invoice bearer token is stored only as a hash');
select is(public.create_invoice_public_link(
  '5c000000-0000-4000-8000-000000000001',
  '5c000000-0000-4000-8000-000000000006', repeat('a', 64),
  current_setting('test.invoice_expiry')::timestamptz,
  '5c000000-0000-4000-8000-000000000011'),
  current_setting('test.invoice_link_id')::uuid,
  'Creating a link retry returns the original link');
select is((select count(*) from public.invoice_public_links), 1::bigint,
  'Only one invoice link is created');
select is(public.revoke_invoice_public_link(
  '5c000000-0000-4000-8000-000000000001',
  current_setting('test.invoice_link_id')::uuid,
  '5c000000-0000-4000-8000-000000000012'),
  true, 'An owner can revoke an invoice link');
select ok((select revoked_at is not null and revoke_operation_id =
  '5c000000-0000-4000-8000-000000000012'::uuid
  from public.invoice_public_links
  where id = current_setting('test.invoice_link_id')::uuid),
  'Revocation is recorded');
select is(public.revoke_invoice_public_link(
  '5c000000-0000-4000-8000-000000000001',
  current_setting('test.invoice_link_id')::uuid,
  '5c000000-0000-4000-8000-000000000012'),
  true, 'Revocation retry is idempotent');
select throws_ok($$update public.invoice_public_links set revoked_at = null$$,
  '42501', null, 'The browser cannot bypass the revocation command');

select * from finish();
rollback;
