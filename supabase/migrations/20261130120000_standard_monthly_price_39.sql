-- Set the published Menos Líos base plan to 39 EUR monthly.
-- yearly_cents is generated from monthly_cents as ten monthly payments.
-- Existing subscriptions keep their agreed price snapshots.
update public.billing_catalog
set monthly_cents = 3900
where plan = 'standard' and seats = 1;