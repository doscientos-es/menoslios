-- Historical/catalog-only references need not commit to a sales price.
-- Leave existing zero prices and the required estimate-line price untouched.
alter table public.catalog_items
  alter column unit_price_cents drop not null,
  alter column unit_price_cents drop default;

comment on column public.catalog_items.unit_price_cents is
  'Default unit sale price before tax, in cents. NULL means not set; zero is a value.';
