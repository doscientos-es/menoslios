import type { IncomingMessage, ServerResponse } from 'node:http'

import { missingSupabaseConfig, reportPublicFailure } from '../server/public-error-diagnostics'
import { readJson, reply } from '../server/visit-report-pdf/http'
import { createOrGetPdf } from '../server/visit-report-pdf/public'
import { renderVisitReport } from '../server/visit-report-pdf/render-node'
import { record, SupabaseReportStore, UpstreamError } from '../server/visit-report-pdf/upstream'

export const config = { api: { bodyParser: false } }

export default async function handler(request: IncomingMessage, response: ServerResponse) {
  if (request.method !== 'POST') return reply(response, 405, { error: 'method_not_allowed' })
  let body: unknown
  try {
    body = await readJson(request, 256)
  } catch {
    return reply(response, 400, { error: 'invalid_request' })
  }
  const token = record(body).token
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token))
    return reply(response, 404, { error: 'not_found' })
  const base = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  const fail = (status: 502 | 503, reason: string, upstreamStatus?: number) => {
    response.setHeader(
      'X-Menoslios-Reference',
      reportPublicFailure('visit_report_pdf', reason, upstreamStatus),
    )
    return reply(response, status, { error: 'unavailable' })
  }
  const missing = missingSupabaseConfig(base, key)
  if (!base || !key || missing) return fail(503, missing ?? 'missing_runtime_url_and_secret')
  try {
    const url = await createOrGetPdf(token, new SupabaseReportStore(base, key), renderVisitReport)
    return reply(response, 200, { url })
  } catch (error) {
    if (error instanceof UpstreamError) {
      if (error.status === 404) return reply(response, 404, { error: 'not_found' })
      return fail(502, error.diagnostic, error.upstreamStatus)
    }
    return fail(502, 'pdf_processing')
  }
}
