-- Apply after the updated public-estimate Edge Function and frontend are live.
create trigger estimates_require_fiscal_on_acceptance before update of status on public.estimates
  for each row execute function app_private.guard_estimate_acceptance_fiscal();
