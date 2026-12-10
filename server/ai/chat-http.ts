import type { IncomingMessage, ServerResponse } from 'node:http'

import {
  createUIMessageStream,
  pipeUIMessageStreamToResponse,
  toUIMessageStream,
  validateUIMessages,
  type UIMessage,
} from 'ai'
import { z } from 'zod'

import { maxChatRequestBytes } from '../../src/features/ai/domain/chat-attachment-limits.js'
import { screenFocusSchema, type ScreenFocus } from '../../src/features/ai/domain/chat-tools.js'
import {
  applyChatTranscripts,
  chatTranscriptSchema,
  chatTranscriptTextSchema,
  type ChatTranscript,
} from '../../src/features/ai/domain/chat-transcript.js'
import { incidentReferenceHeader, newIncidentReference } from '../incident-reference.js'
import { readJson, reply } from '../visit-report-pdf/http.js'
import { decodeChatAudio, validateChatAttachments } from './chat-attachments.js'
import { chatTools, type streamChat } from './chat-provider.js'
import { ChatTranscriptionError } from './chat-transcription.js'

type Reservation = 'allowed' | 'forbidden' | 'limit'

type Dependencies = {
  origin: string
  audioAllowed?: boolean
  transcribe?: (recording: Buffer, signal: AbortSignal) => Promise<string>
  transcribeDictation?: (recording: Buffer, signal: AbortSignal) => Promise<string>
  authenticate: (token: string) => Promise<string | null>
  reserve: (tenantId: string, userId: string) => Promise<Reservation>
  reserveVisitDictation?: (
    tenantId: string,
    userId: string,
    visitId: string,
  ) => Promise<Reservation>
  stream: (
    messages: UIMessage[],
    context: ChatContext,
    signal: AbortSignal,
    focus?: ScreenFocus,
  ) => ReturnType<typeof streamChat>
}

const contextSchema = z
  .object({
    id: z.string().uuid().optional(),
    title: z.string().max(200),
    number: z.string().max(100),
    clientName: z.string().max(200).nullable(),
    lines: z
      .array(
        z
          .object({
            id: z.string().uuid().optional(),
            description: z.string().max(200),
            quantity: z.number().finite(),
            unit: z.string().max(100),
            unitPriceCents: z.number().finite(),
          })
          .strict(),
      )
      .max(10),
    moreLines: z.boolean(),
  })
  .strict()
  .nullable()
type ChatContext = z.infer<typeof contextSchema>
const envelope = z
  .object({
    tenantId: z.string().uuid(),
    messages: z.array(z.unknown()).min(1).max(20),
    context: contextSchema,
    focus: screenFocusSchema.optional(),
  })
  .strict()

const dictationEnvelope = z
  .object({
    mode: z.literal('dictation'),
    tenantId: z.string().uuid(),
    audio: z.string(),
    visitId: z.string().uuid().optional(),
  })
  .strict()

export function createChatHandler(dependencies: Dependencies) {
  return async (request: IncomingMessage, response: ServerResponse) => {
    if (request.method !== 'POST' && request.method !== 'GET')
      return reply(response, 405, { error: 'method_not_allowed' })
    if (
      request.headers.origin !== dependencies.origin &&
      !(request.method === 'GET' && !request.headers.origin)
    )
      return reply(response, 403, { error: 'forbidden' })
    const token = /^Bearer ([^\s]+)$/.exec(request.headers.authorization ?? '')?.[1]
    if (!token || token.length > 8192) return reply(response, 401, { error: 'unauthorized' })
    let userId: string | null
    try {
      userId = await dependencies.authenticate(token)
    } catch {
      return reply(response, 503, { error: 'unavailable' })
    }
    if (!userId) return reply(response, 401, { error: 'unauthorized' })
    if (request.method === 'GET') {
      response.setHeader('Cache-Control', 'no-store')
      return reply(response, 200, {
        audioAllowed: dependencies.audioAllowed === true,
        ...(dependencies.transcribeDictation && { dictationAllowed: true }),
      })
    }

    let body: unknown
    try {
      body = await readJson(request, maxChatRequestBytes)
    } catch {
      return reply(response, 400, { error: 'invalid_input' })
    }

    let tenantId: string
    let messages: UIMessage[] | undefined
    let context: ChatContext = null
    let focus: ScreenFocus | undefined
    let audio: Awaited<ReturnType<typeof validateChatAttachments>>
    let dictation: Buffer | undefined
    let visitId: string | undefined
    const attempt = dictationEnvelope.safeParse(body)
    if (attempt.success) {
      if (!dependencies.transcribeDictation)
        return reply(response, 503, { error: 'dictation_unavailable' })
      tenantId = attempt.data.tenantId
      visitId = attempt.data.visitId
      try {
        dictation = decodeChatAudio(attempt.data.audio)
      } catch {
        return reply(response, 400, { error: 'invalid_attachment' })
      }
    } else {
      try {
        const parsed = envelope.parse(body)
        tenantId = parsed.tenantId
        context = parsed.context
        focus = parsed.focus
        const validated = await validateUIMessages({ messages: parsed.messages, tools: chatTools })
        // Older clients can resend reasoning emitted by a previous version of the stream.
        // Keep the answers and tool calls, but never pass reasoning back as part of the prompt.
        messages = validated.flatMap((message) => {
          if (message.role !== 'assistant') return [message]
          const parts = message.parts.filter((part) => part.type !== 'reasoning')
          return parts.length ? [{ ...message, parts }] : []
        })
        if (
          messages[0]?.role !== 'user' ||
          messages.some(
            (message) =>
              message.role === 'system' ||
              (message.role === 'user' &&
                (!message.parts.some(
                  (part) => (part.type === 'text' && part.text.trim()) || part.type === 'file',
                ) ||
                  message.parts.some((part) => part.type === 'text' && part.text.length > 4000))) ||
              message.parts.some((part) =>
                message.role === 'user'
                  ? part.type !== 'text' && part.type !== 'file'
                  : ![
                      'text',
                      'step-start',
                      'tool-buscar',
                      'tool-mostrar_trabajos_por_facturar',
                      'tool-proponer_cliente',
                      'tool-proponer_edicion_cliente',
                      'tool-proponer_stock',
                      'tool-proponer_materiales',
                      'tool-proponer_referencia_catalogo',
                      'tool-proponer_precios_catalogo',
                      'tool-proponer_edicion_partida',
                      'tool-proponer_partidas',
                      'tool-proponer_presupuesto',
                    ].includes(part.type),
              ),
          )
        )
          throw new Error('invalid message')
      } catch {
        return reply(response, 400, { error: 'invalid_input' })
      }
      try {
        audio = await validateChatAttachments(messages, dependencies.audioAllowed === true)
      } catch {
        return reply(response, 400, { error: 'invalid_attachment' })
      }
    }

    let reservation: Reservation
    try {
      reservation = visitId
        ? dependencies.reserveVisitDictation
          ? await dependencies.reserveVisitDictation(tenantId, userId, visitId)
          : 'forbidden'
        : await dependencies.reserve(tenantId, userId)
    } catch {
      return reply(response, 503, { error: 'unavailable' })
    }
    if (reservation === 'forbidden') return reply(response, 403, { error: 'forbidden' })
    if (reservation === 'limit') return reply(response, 429, { error: 'limit_reached' })
    if (reservation !== 'allowed') return reply(response, 503, { error: 'unavailable' })
    // The client may have disconnected while the reservation was in flight.
    if (response.destroyed) return
    const abort = new AbortController()
    const onClose = () => {
      if (!response.writableFinished) abort.abort()
    }
    response.on('close', onClose)
    try {
      if (dictation && dependencies.transcribeDictation) {
        const result = chatTranscriptTextSchema.safeParse(
          await dependencies.transcribeDictation(dictation, abort.signal),
        )
        if (!result.success) throw new ChatTranscriptionError()
        if (!response.destroyed) return reply(response, 200, { text: result.data })
        return
      }
      if (!messages) return reply(response, 503, { error: 'unavailable' })
      let transcript: ChatTranscript | undefined
      if (audio && dependencies.transcribe) {
        const parsed = chatTranscriptSchema.safeParse({
          messageId: audio.messageId,
          text: await dependencies.transcribe(audio.data, abort.signal),
        })
        if (!parsed.success) throw new ChatTranscriptionError()
        transcript = parsed.data
      }
      const input = transcript
        ? applyChatTranscripts(messages, new Map([[transcript.messageId, transcript.text]]))
        : messages
      const result = await (focus
        ? dependencies.stream(input, context, abort.signal, focus)
        : dependencies.stream(input, context, abort.signal))
      const output = toUIMessageStream({
        stream: result.stream,
        sendReasoning: false,
        onError: (cause) =>
          cause instanceof Error && cause.message === 'ai_input_too_large'
            ? 'ai_input_too_large'
            : 'No se pudo completar la respuesta.',
      })
      await pipeUIMessageStreamToResponse({
        response,
        headers: { 'Cache-Control': 'no-store, no-transform', 'X-Content-Type-Options': 'nosniff' },
        keepAliveMs: 8000,
        stream: transcript
          ? createUIMessageStream({
              execute: ({ writer }) => {
                writer.write({ type: 'data-transcription', data: transcript, transient: true })
                writer.merge(output)
              },
            })
          : output,
      })
    } catch (cause) {
      if (response.destroyed) return
      if (cause instanceof ChatTranscriptionError && !response.headersSent) {
        if (cause.failure === 'provider_http_error' && cause.providerStatus === 429)
          return reply(response, 429, { error: 'limit_reached' })
        if (
          cause.failure === 'provider_timeout' ||
          cause.failure === 'provider_error' ||
          cause.failure === 'invalid_response' ||
          (cause.failure === 'provider_http_error' &&
            ![400, 413, 415].includes(cause.providerStatus ?? 0))
        )
          return reply(response, 503, { error: 'unavailable' })
        return reply(response, 422, { error: 'audio_transcription_failed' })
      }
      if (!response.headersSent) {
        response.setHeader(
          incidentReferenceHeader,
          newIncidentReference({
            area: 'ai_chat',
            reason: 'ai_unavailable',
            tenant: tenantId,
          }),
        )
        return reply(response, 503, { error: 'unavailable' })
      }
      response.end()
    } finally {
      response.off('close', onClose)
    }
  }
}
