-- Two causes that used to be recorded as "server_failure": missing/invalid Stripe setup
-- and a failed database or authentication lookup.
alter table app_private.platform_open_incidents
  drop constraint platform_open_incidents_reason_check;
alter table app_private.platform_open_incidents
  add constraint platform_open_incidents_reason_check check (reason in (
    'missing_runtime_url_and_secret', 'missing_runtime_url', 'missing_runtime_secret',
    'missing_runtime_images', 'invalid_runtime_url', 'invalid_runtime_app_origin',
    'upstream_http', 'upstream_timeout', 'upstream_transport', 'upstream_payload',
    'photo_quota', 'photo_processing_unavailable', 'provider_limit', 'ai_unavailable',
    'worker_unexpected', 'server_failure', 'stripe_not_configured', 'database_unavailable'
  ));
