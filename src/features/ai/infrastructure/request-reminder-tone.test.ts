import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { requestReminderTone } from './request-reminder-tone'

const getSession = vi.hoisted(() => vi.fn())
vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({ auth: { getSession } }),
}))

const uiStream = (...parts: object[]) =>
  new Response(
    parts.map((part) => 'data: ' + JSON.stringify(part) + '\n\n').join('') + 'data: [DONE]\n\n',
    { headers: { 'Content-Type': 'text/event-stream' } },
  )
const signal = () => new AbortController().signal

beforeEach(() => {
  getSession.mockResolvedValue({ data: { session: { access_token: 'test-token' } }, error: null })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('reminder tone request', () => {
  it('uses the licensed chat path with only the style instruction and no invoice context', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        uiStream(
          { type: 'text-start', id: '1' },
          { type: 'text-delta', id: '1', delta: 'for' },
          { type: 'text-delta', id: '1', delta: 'mal' },
          { type: 'text-end', id: '1' },
        ),
      )
    vi.stubGlobal('fetch', fetcher)
    await expect(requestReminderTone('tenant-a', ' breve y serio ', signal())).resolves.toBe(
      'formal',
    )
    const [url, options] = fetcher.mock.calls[0] ?? []
    expect(url).toBe('/api/ai_chat')
    expect(new Headers(options.headers).get('Authorization')).toBe('Bearer test-token')
    expect(JSON.parse(options.body)).toEqual({
      tenantId: 'tenant-a',
      context: null,
      messages: [
        {
          id: expect.any(String),
          role: 'user',
          parts: [{ type: 'text', text: expect.stringContaining('"breve y serio"') }],
        },
      ],
    })
  })

  it('rejects content or tool calls that could introduce unverified facts', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(uiStream({ type: 'text-delta', id: '1', delta: 'Paga 75 € mañana' }))
      .mockResolvedValueOnce(
        uiStream({ type: 'tool-input-start', toolCallId: '1', toolName: 'buscar' }),
      )
    vi.stubGlobal('fetch', fetcher)
    await expect(requestReminderTone('tenant-a', 'cercano', signal())).rejects.toThrow(
      'unexpected_tone',
    )
    await expect(requestReminderTone('tenant-a', 'cercano', signal())).rejects.toThrow(
      'unavailable',
    )
  })

  it('does not send without an active session and surfaces a failed provider call', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('unavailable', { status: 503 }))
    vi.stubGlobal('fetch', fetcher)
    getSession.mockResolvedValueOnce({ data: { session: null }, error: null })
    await expect(requestReminderTone('tenant-a', 'breve', signal())).rejects.toThrow('unauthorized')
    expect(fetcher).not.toHaveBeenCalled()
    await expect(requestReminderTone('tenant-a', 'breve', signal())).rejects.toThrow('unavailable')
  })
})
