import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'

import { missingSupabaseConfig, reportPublicFailure } from '../server/public-error-diagnostics'
import { readJson, reply } from '../server/visit-report-pdf/http'
import {
  decodePortalSnapshot,
  portalTokenPattern,
} from '../src/features/clients/domain/customer-portal'

export const config = { api: { bodyParser: false } }

export default async function customerPortal(request: IncomingMessage, response: ServerResponse) {
  response.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive')
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    return reply(response, 405, { error: 'method_not_allowed' })
  }
  const notFound = () => reply(response, 404, { error: 'not_found' })
  if (
    request.headers['sec-fetch-site'] === 'cross-site' ||
    !request.headers['content-type']?.startsWith('application/json')
  )
    return notFound()
  let body: unknown
  try {
    body = await readJson(request, 120)
  } catch {
    return notFound()
  }
  const token = body && typeof body === 'object' && 'token' in body ? body.token : undefined
  if (typeof token !== 'string' || !portalTokenPattern.test(token)) return notFound()
  const base = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  const fail = (status: 502 | 503, reason: string, upstreamStatus?: number) => {
    response.setHeader(
      'X-Menoslios-Reference',
      reportPublicFailure('customer_portal', reason, upstreamStatus),
    )
    return reply(response, status, { error: 'unavailable' })
  }
  const missing = missingSupabaseConfig(base, key)
  if (!base || !key || missing) return fail(503, missing ?? 'missing_runtime_url_and_secret')
  let upstream: Response
  try {
    upstream = await fetch(new URL('/rest/v1/rpc/read_client_portal_grant', base), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify({ p_token_hash: createHash('sha256').update(token).digest('hex') }),
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(8_000),
    })
  } catch (error) {
    return fail(
      502,
      error instanceof Error && error.name === 'TimeoutError'
        ? 'upstream_timeout'
        : 'upstream_transport',
    )
  }
  if (!upstream.ok) return fail(502, 'upstream_http', upstream.status)
  try {
    const output: unknown = await upstream.json()
    if (output === null) return notFound()
    const grant = decodePortalSnapshot(output)
    if (!grant) return fail(502, 'upstream_payload')
    if (Date.parse(grant.expiresAt) <= Date.now()) return notFound()
    return reply(response, 200, grant)
  } catch {
    return fail(502, 'upstream_payload')
  }
}
