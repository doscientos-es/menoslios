import type { IncomingMessage, ServerResponse } from 'node:http'

import { createClient } from '@supabase/supabase-js'

import { createChatHandler } from '../server/ai/chat-http.js'
import { streamChat } from '../server/ai/chat-provider.js'
import { transcribeChatAudio, transcribeChatDictation } from '../server/ai/chat-transcription.js'
import { visitReportReservation } from '../server/ai/http.js'
import { aiAppOrigin, aiConfig } from '../server/ai/provider-config.js'
import { reply } from '../server/visit-report-pdf/http.js'

export const config = { api: { bodyParser: false } }

export default async function handler(request: IncomingMessage, response: ServerResponse) {
  const startedAt = Date.now()
  // oxlint-disable-next-line no-console -- Method only; used to confirm requests reach this route.
  console.info('[ai_chat] request_received', { method: request.method })
  response.once('finish', () => {
    // oxlint-disable-next-line no-console -- Status and duration only; no request payload is logged.
    console.info('[ai_chat] request_finished', {
      method: request.method,
      status: response.statusCode,
      durationMs: Date.now() - startedAt,
    })
  })
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env
  const origin = aiAppOrigin(process.env)
  const ai = aiConfig(process.env)
  if (!origin || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !ai)
    return reply(response, 503, { error: 'not_configured' })
  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  return createChatHandler({
    origin,
    audioAllowed: true,
    transcribeDictation: (data, signal) => transcribeChatDictation(data, ai, signal),
    ...(ai.provider === 'openai' && {
      transcribe: (data, signal) => transcribeChatAudio(data, ai.apiKey, signal),
    }),
    authenticate: async (token) => {
      const { data, error } = await admin.auth.getUser(token)
      if (error) {
        if (error.message === 'Unregistered API key' || error.status !== 401) {
          throw new Error('authentication_unavailable')
        }
        return null
      }
      return data.user?.id ?? null
    },
    reserve: async (tenantId, userId) => {
      const { data, error } = await admin.rpc('reserve_ai_request', {
        p_tenant: tenantId,
        p_user: userId,
        p_task: 'estimate',
      })
      if (error || (data !== 'allowed' && data !== 'forbidden' && data !== 'limit'))
        throw new Error('reservation_unavailable')
      return data
    },
    reserveVisitDictation: async (tenantId, userId, visitId) => {
      const { data, error } = await admin.rpc('reserve_ai_visit_report', {
        p_tenant: tenantId,
        p_user: userId,
        p_visit: visitId,
      })
      const parsed = visitReportReservation.safeParse(data)
      if (error || !parsed.success) throw new Error('reservation_unavailable')
      return parsed.data.status
    },
    stream: (messages, context, signal, focus) => streamChat(messages, ai, context, signal, focus),
  })(request, response)
}
