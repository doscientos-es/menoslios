import { z } from 'zod'

import { maxChatAudioBytes } from '../../src/features/ai/domain/chat-attachment-limits.js'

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
    const result = z
      .object({ text: z.string().trim().min(1).max(1200) })
      .safeParse(await response.json())
    if (!result.success) throw new ChatTranscriptionError()
    return result.data.text
  } catch {
    throw new ChatTranscriptionError()
  }
}
