import type { IncomingMessage, ServerResponse } from 'node:http'

import { z } from 'zod'

import { tagIncident } from '../incident-reference.js'
import { readJson, reply } from '../visit-report-pdf/http.js'
import { parseAiRequest, type AiRequest } from './request.js'
import { AiProviderHttpError } from './token-budget.js'

type Reservation = 'allowed' | 'forbidden' | 'limit'
export const visitReportReservation = z.discriminatedUnion('status', [
  z.object({ status: z.literal('allowed'), title: z.string().min(1).max(200) }).strict(),
  z.object({ status: z.literal('forbidden') }).strict(),
  z.object({ status: z.literal('limit') }).strict(),
])
type Dependencies = {
  origin: string
  authenticate: (token: string) => Promise<string | null>
  reserve: (tenantId: string, userId: string, task: 'estimate' | 'receipt') => Promise<Reservation>
  reserveVisitReport?: (
    tenantId: string,
    userId: string,
    visitId: string,
  ) => Promise<z.infer<typeof visitReportReservation>>
  generate: (input: AiRequest, visitTitle?: string) => Promise<unknown>
}

const envelope = z.object({ tenantId: z.string().uuid(), request: z.unknown() }).strict()

/** Identity is verified before reading documents; the database must atomically authorize and reserve. */
export function createAiHandler(dependencies: Dependencies) {
  return async (request: IncomingMessage, response: ServerResponse) => {
    if (request.method !== 'POST') return reply(response, 405, { error: 'method_not_allowed' })
    if (request.headers.origin !== dependencies.origin)
      return reply(response, 403, { error: 'forbidden' })
    const token = /^Bearer ([^\s]+)$/.exec(request.headers.authorization ?? '')?.[1]
    if (!token || token.length > 8192) return reply(response, 401, { error: 'unauthorized' })

    let userId: string | null
    try {
      userId = await dependencies.authenticate(token)
    } catch {
      tagIncident(response, { area: 'ai_suggestion', reason: 'database_unavailable' })
      return reply(response, 503, { error: 'unavailable' })
    }
    if (!userId) return reply(response, 401, { error: 'unauthorized' })

    let tenantId: string
    let input: AiRequest
    try {
      const parsed = envelope.parse(await readJson(request, 2_900_000))
      tenantId = parsed.tenantId
      input = parseAiRequest(parsed.request)
    } catch {
      return reply(response, 400, { error: 'invalid_input' })
    }
    if (input.task === 'supplier-invoice') return reply(response, 400, { error: 'invalid_input' })
    let reservation: Reservation
    let visitTitle: string | undefined
    try {
      if (input.task === 'visit-report') {
        if (!dependencies.reserveVisitReport) throw new Error('reservation_unavailable')
        const result = await dependencies.reserveVisitReport(tenantId, userId, input.visitId)
        reservation = result.status
        if (result.status === 'allowed') visitTitle = result.title
      } else {
        // Both document extraction tools require office access and consume the same AI credits.
        reservation = await dependencies.reserve(
          tenantId,
          userId,
          input.task === 'supplier-catalog' ? 'receipt' : input.task,
        )
      }
    } catch {
      tagIncident(response, {
        area: 'ai_suggestion',
        reason: 'database_unavailable',
        tenant: tenantId,
      })
      return reply(response, 503, { error: 'unavailable' })
    }
    if (reservation === 'forbidden') return reply(response, 403, { error: 'forbidden' })
    if (reservation === 'limit') return reply(response, 429, { error: 'limit_reached' })
    // Unknown values must never grant access, even if the backing RPC changes.
    if (reservation !== 'allowed') {
      tagIncident(response, {
        area: 'ai_suggestion',
        reason: 'database_unavailable',
        tenant: tenantId,
      })
      return reply(response, 503, { error: 'unavailable' })
    }
    try {
      const suggestion = visitTitle
        ? await dependencies.generate(input, visitTitle)
        : await dependencies.generate(input)
      return reply(response, 200, { suggestion })
    } catch (error) {
      if (error instanceof Error && error.message === 'ai_input_too_large')
        return reply(response, 413, { error: 'input_too_large' })
      const providerLimit =
        error instanceof AiProviderHttpError && [402, 429].includes(error.status)
      const reason = providerLimit ? 'provider_limit' : 'ai_unavailable'
      tagIncident(response, { area: 'ai_suggestion', reason, tenant: tenantId })
      return reply(response, 503, { error: providerLimit ? 'provider_limit' : 'unavailable' })
    }
  }
}
