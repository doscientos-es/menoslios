import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { generateText, jsonSchema, Output } from 'ai'
import { z } from 'zod'

import { maxChatAudioBytes } from '../../src/features/ai/domain/chat-attachment-limits.js'
import { chatTranscriptTextSchema } from '../../src/features/ai/domain/chat-transcript.js'
import type { AiConfig } from './provider-config.js'
import { countInput } from './token-budget.js'

const dictationResult = z.object({ text: chatTranscriptTextSchema })

export class ChatTranscriptionError extends Error {
  constructor() {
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
  if (data.length <= 44 || data.length > maxChatAudioBytes) throw new ChatTranscriptionError()
  const form = new FormData()
  form.set('model', 'gpt-transcribe')
  form.set('file', new File([Uint8Array.from(data)], 'audio.wav', { type: 'audio/wav' }))
  try {
    const response = await fetcher('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
    })
    if (!response.ok) throw new ChatTranscriptionError()
    const result = dictationResult.safeParse(await response.json())
    if (!result.success) throw new ChatTranscriptionError()
    return result.data.text
  } catch {
    throw new ChatTranscriptionError()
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
  if (data.length <= 44 || data.length > maxChatAudioBytes) throw new ChatTranscriptionError()
  const guardedFetch: typeof fetch = async (url, init) => {
    const requestUrl = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url
    await countInput(config, requestUrl, init, fetcher)
    return fetcher(url, init)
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
      abortSignal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
      providerOptions: /^gemini-3[.-]/.test(config.model)
        ? { google: { thinkingConfig: { thinkingLevel: 'minimal' } } }
        : {},
    })
    if (result.finishReason !== 'stop') throw new ChatTranscriptionError()
    const parsed = dictationResult.safeParse(result.output)
    if (!parsed.success) throw new ChatTranscriptionError()
    return parsed.data.text
  } catch {
    throw new ChatTranscriptionError()
  }
}
