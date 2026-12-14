-- Keep existing suppliers and their inventory relationships intact.
alter table public.suppliers
  add column contact_name text not null default '' check (char_length(contact_name) <= 160),
  add column legal_name text not null default '' check (char_length(legal_name) <= 160),
  add column tax_id text not null default '' check (char_length(tax_id) <= 32),
  add column fiscal_address text not null default '' check (char_length(fiscal_address) <= 300),
  add column fiscal_postcode text not null default '' check (char_length(fiscal_postcode) <= 20),
  add column fiscal_city text not null default '' check (char_length(fiscal_city) <= 100),
  add column fiscal_region text not null default '' check (char_length(fiscal_region) <= 100),
  add column fiscal_country text not null default '' check (char_length(fiscal_country) <= 100);