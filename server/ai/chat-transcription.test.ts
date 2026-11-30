import { expect, it, vi } from 'vitest'

import { maxChatAudioBytes } from '../../src/features/ai/domain/chat-attachment-limits'
import { transcribeChatAudio } from './chat-transcription'

it('sends one bounded multipart WAV request to the configured OpenAI project', async () => {
  const wav = Buffer.alloc(44 + 32_000)
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    expect(url).toBe('https://api.openai.com/v1/audio/transcriptions')
    expect(init).toMatchObject({
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: 'Bearer test' },
      signal: expect.any(AbortSignal),
    })
    const form = init?.body as FormData
    expect(form.get('model')).toBe('gpt-transcribe')
    const file = form.get('file')
    expect(file).toBeInstanceOf(File)
    expect(file).toMatchObject({ type: 'audio/wav', name: 'audio.wav', size: wav.length })
    return Response.json({ text: ' Se ha revisado el cuadro. ' })
  })
  const abort = new AbortController()
  expect(await transcribeChatAudio(wav, 'test', abort.signal, fetcher)).toBe(
    'Se ha revisado el cuadro.',
  )
  expect(fetcher).toHaveBeenCalledOnce()
})

it('rejects oversized recordings and handles provider failures without exposing the response', async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({ error: 'details' }, { status: 400 }),
  )
  const signal = new AbortController().signal
  await expect(
    transcribeChatAudio(Buffer.alloc(maxChatAudioBytes + 1), 'test', signal, fetcher),
  ).rejects.toThrow('audio_transcription_failed')
  expect(fetcher).not.toHaveBeenCalled()
  await expect(transcribeChatAudio(Buffer.alloc(50), 'test', signal, fetcher)).rejects.toThrow(
    'audio_transcription_failed',
  )
  expect(fetcher).toHaveBeenCalledOnce()
})
