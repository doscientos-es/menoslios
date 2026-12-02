import { incidentDiagnostic, incidentReferenceHeader } from '../server/incident-reference.ts'
import { missingSupabaseConfig } from '../server/public-error-diagnostics.ts'

const areas = new Map([
  ['/api/ai_chat', 'ai_chat'],
  ['/api/ai_suggestion', 'ai_suggestion'],
  ['/api/customer_portal', 'customer_portal'],
  ['/api/public-pricing', 'public_pricing'],
  ['/api/stripe_connect_authorize', 'stripe_connect'],
  ['/api/stripe_connect_callback', 'stripe_connect'],
  ['/api/stripe_connect_webhook', 'stripe_connect'],
  ['/api/visit_report_pdf', 'visit_report_pdf'],
  ['/api/visit_report_pdf_worker', 'visit_report_worker'],
  ['/api/intervention-request/check', 'intervention_intake'],
  ['/api/intervention-request/submit', 'intervention_intake'],
])

const allowedReasons = new Set([
  'missing_runtime_url_and_secret',
  'missing_runtime_url',
  'missing_runtime_secret',
  'missing_runtime_images',
  'invalid_runtime_url',
  'invalid_runtime_app_origin',
  'upstream_http',
  'upstream_timeout',
  'upstream_transport',
  'upstream_payload',
  'photo_quota',
  'photo_processing_unavailable',
  'worker_unexpected',
  'server_failure',
  'provider_limit',
  'ai_unavailable',
  'stripe_not_configured',
  'database_unavailable',
])

async function persistIncident(env, data, fetcher) {
  const url = env.SUPABASE_URL
  const key = env.SUPABASE_SERVICE_ROLE_KEY
  if (missingSupabaseConfig(url, key)) return
  const headers = { 'Content-Type': 'application/json', apikey: key }
  if (!key.startsWith('sb_')) headers.Authorization = `Bearer ${key}`
  const response = await fetcher(new URL('/rest/v1/rpc/platform_record_open_incident', url), {
    method: 'POST',
    headers,
    body: JSON.stringify(data),
    redirect: 'manual',
    cache: 'no-store',
    signal: AbortSignal.timeout(2500),
  })
  // Consume the tiny RPC response. No exception or response text is forwarded/logged.
  if (response.ok) await response.json()
  else await response.body?.cancel()
}

export function recordFinalFailure(path, response, env, ctx, fetcher = fetch) {
  const area = areas.get(path)
  if (!area || response.status < 500 || response.status > 599) return response
  const existing = response.headers.get(incidentReferenceHeader)
  const diagnostic = incidentDiagnostic(existing, area)
  const reason = allowedReasons.has(diagnostic?.reason) ? diagnostic.reason : 'server_failure'
  const reference = diagnostic ? existing : crypto.randomUUID()
  const data = {
    p_tenant: diagnostic?.tenant ?? null,
    p_area: area,
    p_status: response.status,
    p_reason: reason,
    p_upstream_status: diagnostic?.upstreamStatus ?? 0,
    p_reference: reference,
  }
  // Best effort. No retries that could double-count, and nothing changes the API response.
  ctx.waitUntil(persistIncident(env, data, fetcher).catch(() => undefined))
  if (existing === reference) return response
  const result = new Response(response.body, response)
  result.headers.set(incidentReferenceHeader, reference)
  return result
}
