-- Payment is optional and separate from the accounting date. Do not backfill or create payments.
alter table public.ledger_entries
  add column paid_on date,
  add constraint ledger_entries_expense_paid_on_check check (
    paid_on is null or (kind = 'expense' and paid_on between date '0001-01-01' and date '9999-12-31')
  );
comment on column public.ledger_entries.paid_on is
  'Optional actual payment date entered for a manual expense; does not change entry_date or create a settlement.';
