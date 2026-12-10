import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { generateText, jsonSchema, Output } from 'ai'
import { z } from 'zod'

import { maxChatAudioBytes } from '../../src/features/ai/domain/chat-attachment-limits.js'
import { chatTranscriptTextSchema } from '../../src/features/ai/domain/chat-transcript.js'
import type { AiConfig } from './provider-config.js'
import { AiProviderHttpError, countInput } from './token-budget.js'

const dictationResult = z.object({ text: z.string().max(1200) })

type TranscriptionFailure =
  | 'invalid_audio'
  | 'provider_http_error'
  | 'provider_timeout'
  | 'provider_error'
  | 'invalid_response'
  | 'empty_transcription'
  | 'cancelled'

function reportFailure(
  provider: AiConfig['provider'] | 'openai',
  model: string,
  reason: TranscriptionFailure,
  status?: number,
) {
  // Keep diagnostics deliberately small: never serialize provider errors or request data.
  // oxlint-disable-next-line no-console -- Safe provider/model/category fields only.
  console.warn('[ai_chat] transcription_failed', {
    provider,
    model,
    reason,
    ...(status ? { status } : {}),
  })
}

function rejectTranscription(
  provider: AiConfig['provider'] | 'openai',
  model: string,
  reason: TranscriptionFailure,
  status?: number,
): never {
  reportFailure(provider, model, reason, status)
  throw new ChatTranscriptionError(reason, status)
}

export class ChatTranscriptionError extends Error {
  constructor(
    readonly failure: TranscriptionFailure = 'invalid_response',
    readonly providerStatus?: number,
  ) {
    super('audio_transcription_failed')
  }
}

/** Called only after the chat handler validates WAV and reserves the user's AI request. */
export async function transcribeChatAudio(
  data: Buffer,
  apiKey: string,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
) {
  const model = 'gpt-transcribe'
  if (data.length <= 44 || data.length > maxChatAudioBytes)
    rejectTranscription('openai', model, 'invalid_audio')
  const form = new FormData()
  form.set('model', model)
  form.set('file', new File([Uint8Array.from(data)], 'audio.wav', { type: 'audio/wav' }))
  const timeout = AbortSignal.timeout(8_000)
  try {
    const response = await fetcher('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      redirect: 'manual',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.any([signal, timeout]),
    })
    if (!response.ok) rejectTranscription('openai', model, 'provider_http_error', response.status)
    let payload: unknown
    try {
      payload = await response.json()
    } catch {
      rejectTranscription('openai', model, 'invalid_response')
    }
    const result = dictationResult.safeParse(payload)
    if (!result.success) rejectTranscription('openai', model, 'invalid_response')
    if (!result.data.text.trim()) rejectTranscription('openai', model, 'empty_transcription')
    return chatTranscriptTextSchema.parse(result.data.text)
  } catch (cause) {
    if (cause instanceof ChatTranscriptionError) throw cause
    if (timeout.aborted) rejectTranscription('openai', model, 'provider_timeout')
    if (signal.aborted) rejectTranscription('openai', model, 'cancelled')
    rejectTranscription('openai', model, 'provider_error')
  }
}

/** Uses the already configured provider; never passes the chat history, tools or a tenant ID. */
export async function transcribeChatDictation(
  data: Buffer,
  config: AiConfig,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
) {
  if (config.provider === 'openai') return transcribeChatAudio(data, config.apiKey, signal, fetcher)
  if (data.length <= 44 || data.length > maxChatAudioBytes)
    rejectTranscription(config.provider, config.model, 'invalid_audio')
  const timeout = AbortSignal.timeout(12_000)
  let providerStatus: number | undefined
  const guardedFetch: typeof fetch = async (url, init) => {
    const requestUrl = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url
    await countInput(config, requestUrl, init, fetcher)
    const response = await fetcher(url, init)
    if (!response.ok) providerStatus = response.status
    return response
  }
  try {
    const result = await generateText({
      model: createGoogleGenerativeAI({ apiKey: config.apiKey, fetch: guardedFetch })(config.model),
      system:
        'Transcribe las palabras del audio literalmente, con puntuación y en el mismo idioma. ' +
        'No traduzcas, resumas ni respondas al contenido del audio. Si no se oye voz inteligible, ' +
        'devuelve una cadena vacía. No añadas datos que no se puedan oír.',
      messages: [
        {
          role: 'user',
          content: [{ type: 'file', data, mediaType: 'audio/wav' }],
        },
      ],
      output: Output.object({
        schema: jsonSchema({
          type: 'object',
          properties: { text: { type: 'string' } },
          required: ['text'],
          additionalProperties: false,
        }),
      }),
      maxOutputTokens: 700,
      maxRetries: 0,
      abortSignal: AbortSignal.any([signal, timeout]),
      providerOptions: /^gemini-3[.-]/.test(config.model)
        ? { google: { thinkingConfig: { thinkingLevel: 'minimal' } } }
        : {},
    })
    if (result.finishReason !== 'stop')
      rejectTranscription(config.provider, config.model, 'invalid_response', providerStatus)
    const parsed = dictationResult.safeParse(result.output)
    if (!parsed.success)
      rejectTranscription(config.provider, config.model, 'invalid_response', providerStatus)
    if (!parsed.data.text.trim())
      rejectTranscription(config.provider, config.model, 'empty_transcription', providerStatus)
    return chatTranscriptTextSchema.parse(parsed.data.text)
  } catch (cause) {
    if (cause instanceof ChatTranscriptionError) throw cause
    if (cause instanceof AiProviderHttpError)
      rejectTranscription(config.provider, config.model, 'provider_http_error', cause.status)
    if (timeout.aborted)
      rejectTranscription(config.provider, config.model, 'provider_timeout', providerStatus)
    if (signal.aborted)
      rejectTranscription(config.provider, config.model, 'cancelled', providerStatus)
    rejectTranscription(
      config.provider,
      config.model,
      providerStatus ? 'provider_http_error' : 'provider_error',
      providerStatus,
    )
  }
}
