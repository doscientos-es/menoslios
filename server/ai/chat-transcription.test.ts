import { expect, it, vi } from 'vitest'

import { maxChatAudioBytes } from '../../src/features/ai/domain/chat-attachment-limits'
import { transcribeChatAudio, transcribeChatDictation } from './chat-transcription'

it('sends one bounded multipart WAV request to the configured OpenAI project', async () => {
  const wav = Buffer.alloc(44 + 32_000)
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    expect(url).toBe('https://api.openai.com/v1/audio/transcriptions')
    expect(init).toMatchObject({
      method: 'POST',
      redirect: 'manual',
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

it('rejects redirects instead of following them with provider credentials', async () => {
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
    expect(init?.redirect).toBe('manual')
    return new Response(null, { status: 302, headers: { Location: 'https://other.example/' } })
  })
  await expect(
    transcribeChatAudio(Buffer.alloc(100), 'fixture', new AbortController().signal, fetcher),
  ).rejects.toMatchObject({ failure: 'provider_http_error', providerStatus: 302 })
  expect(fetcher).toHaveBeenCalledOnce()
})

it('uses the same configured Gemini model with an audio-only, token-bounded request', async () => {
  const wav = Buffer.alloc(44 + 32_000, 1)
  const config = {
    provider: 'google' as const,
    model: 'gemini-3.1-flash-lite',
    apiKey: 'fixture',
  }
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    expect(init?.signal).toBeInstanceOf(AbortSignal)
    const endpoint = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url
    expect(endpoint).toMatch(
      /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-3\.1-flash-lite:/,
    )
    if (typeof init?.body !== 'string') throw new Error('Missing provider request body')
    const input = JSON.parse(init.body)
    const generation = input.generateContentRequest ?? input
    expect(generation.contents[0].parts).toEqual([
      { inlineData: { mimeType: 'audio/wav', data: wav.toString('base64') } },
    ])
    expect(generation).not.toHaveProperty('tools')
    expect(generation).not.toHaveProperty('tenantId')
    if (endpoint.endsWith(':countTokens')) return Response.json({ totalTokens: 100 })
    expect(endpoint).toMatch(/:generateContent$/)
    return Response.json({
      candidates: [
        {
          finishReason: 'STOP',
          content: { role: 'model', parts: [{ text: '{"text":"Cambia el filtro."}' }] },
        },
      ],
    })
  })
  const signal = new AbortController().signal
  await expect(transcribeChatDictation(wav, config, signal, fetcher)).resolves.toBe(
    'Cambia el filtro.',
  )
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it('uses the established OpenAI transcription route for the configured OpenAI project', async () => {
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    expect(url).toBe('https://api.openai.com/v1/audio/transcriptions')
    if (!(init?.body instanceof FormData)) throw new Error('Missing audio request form')
    expect(init.body.get('model')).toBe('gpt-transcribe')
    return Response.json({ text: 'Revisé la toma.' })
  })
  await expect(
    transcribeChatDictation(
      Buffer.alloc(100),
      { provider: 'openai', model: 'fixture-chat', apiKey: 'fixture' },
      new AbortController().signal,
      fetcher,
    ),
  ).resolves.toBe('Revisé la toma.')
  expect(fetcher).toHaveBeenCalledOnce()
})

it('limits cloud transcription to a provider deadline and does not leak its error', async () => {
  const timer = new AbortController()
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timer.signal)
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
    return new Promise((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
      timer.abort(new Error('provider secret details'))
    })
  })
  try {
    await expect(
      transcribeChatDictation(
        Buffer.alloc(100),
        { provider: 'openai', model: 'fixture', apiKey: 'fixture' },
        new AbortController().signal,
        fetcher,
      ),
    ).rejects.toThrow(/^audio_transcription_failed$/)
    expect(timeout).toHaveBeenCalledExactlyOnceWith(8_000)
    expect(fetcher).toHaveBeenCalledOnce()
  } finally {
    timeout.mockRestore()
  }
})

it('records safe provider failure categories and statuses without logging response content', async () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const responseBody = 'credential-like-private-response'
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({ error: responseBody }, { status: 429 }),
  )
  try {
    await expect(
      transcribeChatAudio(
        Buffer.alloc(100),
        'secret-fixture',
        new AbortController().signal,
        fetcher,
      ),
    ).rejects.toThrow(/^audio_transcription_failed$/)
    expect(warning).toHaveBeenCalledWith('[ai_chat] transcription_failed', {
      provider: 'openai',
      model: 'gpt-transcribe',
      reason: 'provider_http_error',
      status: 429,
    })
    expect(JSON.stringify(warning.mock.calls)).not.toContain(responseBody)
    expect(JSON.stringify(warning.mock.calls)).not.toContain('secret-fixture')
  } finally {
    warning.mockRestore()
  }
})

it('distinguishes an empty transcript from an invalid provider response', async () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    const empty = vi.fn<typeof fetch>(async () => Response.json({ text: '   ' }))
    await expect(
      transcribeChatAudio(Buffer.alloc(100), 'fixture', new AbortController().signal, empty),
    ).rejects.toMatchObject({ failure: 'empty_transcription' })
    expect(warning).toHaveBeenLastCalledWith('[ai_chat] transcription_failed', {
      provider: 'openai',
      model: 'gpt-transcribe',
      reason: 'empty_transcription',
    })
    const invalid = vi.fn<typeof fetch>(async () => Response.json({ unexpected: true }))
    await expect(
      transcribeChatAudio(Buffer.alloc(100), 'fixture', new AbortController().signal, invalid),
    ).rejects.toMatchObject({ failure: 'invalid_response' })
    expect(warning).toHaveBeenLastCalledWith('[ai_chat] transcription_failed', {
      provider: 'openai',
      model: 'gpt-transcribe',
      reason: 'invalid_response',
    })
  } finally {
    warning.mockRestore()
  }
})
