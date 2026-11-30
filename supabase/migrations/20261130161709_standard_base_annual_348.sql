-- One included person: €34.80 monthly or €348 yearly (€29/month equivalent).
-- The generated yearly price is ten monthly payments. Do not change seats,
-- module rates, tenant price snapshots or any previously reserved charges.
update public.billing_catalog
set monthly_cents = 3480
where plan = 'standard' and seats = 1 and monthly_cents = 3900;
