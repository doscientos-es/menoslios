import type { UIMessage } from 'ai'
import { afterEach, expect, it, vi } from 'vitest'

import { streamChat } from './chat-provider'
import { maxChatInputTokens } from './token-budget'

afterEach(() => vi.unstubAllGlobals())

it('counts the real Gemini streaming request before forwarding streamed text', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ totalTokens: 100 }), {
        headers: { 'content-type': 'application/json' },
      }),
    )
    .mockResolvedValueOnce(
      new Response(
        'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"Hola"}]},"finishReason":"STOP"}]}\n\n',
        { headers: { 'content-type': 'text/event-stream' } },
      ),
    )
  vi.stubGlobal('fetch', fetcher)
  const result = await streamChat(
    [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Hola' }] }],
    { provider: 'google', model: 'gemini-3.1-flash-lite', apiKey: 'test' },
    null,
    new AbortController().signal,
  )
  const events = []
  for await (const event of result.stream) events.push(event)
  expect(events).toContainEqual(expect.objectContaining({ type: 'text-delta', text: 'Hola' }))
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(String(fetcher.mock.calls[0]?.[0])).toContain(':countTokens')
  expect(String(fetcher.mock.calls[1]?.[0])).toContain(':streamGenerateContent')
})

it('streams a search tool call with validated arguments', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ totalTokens: 100 }), {
        headers: { 'content-type': 'application/json' },
      }),
    )
    .mockResolvedValueOnce(
      new Response(
        'data: {"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"buscar","args":{"type":"clientes","query":"Marta"}}}]},"finishReason":"STOP"}]}\n\n',
        { headers: { 'content-type': 'text/event-stream' } },
      ),
    )
  vi.stubGlobal('fetch', fetcher)
  const result = await streamChat(
    [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Busca a Marta' }] }],
    { provider: 'google', model: 'gemini-3.1-flash-lite', apiKey: 'test' },
    null,
    new AbortController().signal,
  )
  const events = []
  for await (const event of result.stream) events.push(event)
  expect(events).toContainEqual(
    expect.objectContaining({
      type: 'tool-call',
      toolName: 'buscar',
      input: { type: 'clientes', query: 'Marta' },
    }),
  )
})

it('counts image and audio content before allowing a Gemini request', async () => {
  const fetcher = vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ totalTokens: maxChatInputTokens + 1 }), {
      headers: { 'content-type': 'application/json' },
    }),
  )
  vi.stubGlobal('fetch', fetcher)
  const result = await streamChat(
    [
      {
        id: 'u',
        role: 'user',
        parts: [
          { type: 'text', text: 'Analiza los adjuntos' },
          { type: 'file', mediaType: 'image/jpeg', url: 'data:image/jpeg;base64,YWJj' },
          { type: 'file', mediaType: 'audio/wav', url: 'data:audio/wav;base64,ZGVm' },
        ],
      },
    ],
    { provider: 'google', model: 'gemini-3.1-flash-lite', apiKey: 'test' },
    null,
    new AbortController().signal,
  )
  for await (const _event of result.stream) {
    /* consume the stream */
  }
  expect(fetcher).toHaveBeenCalledOnce()
  const counted = JSON.parse(fetcher.mock.calls[0]?.[1]?.body as string)
  expect(JSON.stringify(counted)).toContain('image/jpeg')
  expect(JSON.stringify(counted)).toContain('audio/wav')
  expect(String(fetcher.mock.calls[0]?.[0])).toContain(':countTokens')
})

it.each(['input-available', 'output-available'] as const)(
  'preserves a %s client draft when the next turn adds an email without replaying the proposal tool',
  async (state) => {
    const client = {
      name: 'Taller de prueba',
      email: null,
      taxId: null,
      phone: null,
      address: 'Calle de prueba, 42',
    }
    const email = 'cliente@example.invalid'
    const item = {
      type: 'function_call',
      id: 'fc_draft',
      call_id: 'call_updated',
      name: 'proponer_cliente',
      arguments: JSON.stringify({ ...client, email }),
    }
    const providerEvents = [
      {
        type: 'response.created',
        response: { id: 'resp_synthetic', created_at: 100, model: 'synthetic' },
      },
      { type: 'response.output_item.added', output_index: 0, item: { ...item, arguments: '' } },
      {
        type: 'response.function_call_arguments.delta',
        output_index: 0,
        item_id: item.id,
        delta: item.arguments,
      },
      {
        type: 'response.output_item.done',
        output_index: 0,
        item: { ...item, status: 'completed' },
      },
      { type: 'response.completed', response: {} },
    ]
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ input_tokens: 1200 }))
      .mockResolvedValueOnce(
        new Response(
          providerEvents
            .map(
              (event) => `data: ${JSON.stringify(event)}

`,
            )
            .join(''),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
      )
    vi.stubGlobal('fetch', fetcher)
    const messages: UIMessage[] = [
      { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Prepara un presupuesto' }] },
      {
        id: 'a1',
        role: 'assistant',
        parts: [
          { type: 'step-start' },
          {
            type: 'tool-buscar',
            toolCallId: 'call_search',
            state: 'output-available',
            input: { type: 'clientes', query: 'Taller' },
            output: { type: 'clientes', matches: [] },
          },
          { type: 'text', text: '¿Para qué cliente?' },
        ],
      },
      {
        id: 'u2',
        role: 'user',
        parts: [{ type: 'text', text: 'Para un cliente nuevo llamado Taller de prueba' }],
      },
      {
        id: 'a2',
        role: 'assistant',
        parts: [
          { type: 'step-start' },
          {
            type: 'tool-proponer_cliente',
            toolCallId: 'call_old',
            input: client,
            ...(state === 'input-available'
              ? { state }
              : { state, output: { estado: 'pendiente' } }),
          },
        ],
      },
      { id: 'u3', role: 'user', parts: [{ type: 'text', text: `Ponle el mail ${email}` }] },
    ]
    const snapshot = structuredClone(messages)
    const result = await streamChat(
      messages,
      { provider: 'openai', model: 'gpt-6-luna', apiKey: 'synthetic' },
      null,
      new AbortController().signal,
    )
    const events = []
    for await (const event of result.stream) events.push(event)
    expect(events).not.toContainEqual(expect.objectContaining({ type: 'error' }))
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'tool-call',
        toolName: 'proponer_cliente',
        input: { ...client, email },
      }),
    )
    expect(messages).toEqual(snapshot)
    expect(fetcher).toHaveBeenCalledTimes(2)
    const counted = JSON.parse(fetcher.mock.calls[0]?.[1]?.body as string)
    const generated = JSON.parse(fetcher.mock.calls[1]?.[1]?.body as string)
    expect(generated.input).toEqual(counted.input)
    expect(generated.store).toBe(false)
    expect(generated.input).toContainEqual(
      expect.objectContaining({ type: 'function_call', name: 'buscar', call_id: 'call_search' }),
    )
    expect(generated.input).toContainEqual(
      expect.objectContaining({ type: 'function_call_output', call_id: 'call_search' }),
    )
    const prompt = JSON.stringify(generated.input)
    expect(prompt).not.toContain('call_old')
    expect(prompt).toContain('Calle de prueba, 42') // Only present in the earlier proposal.
    expect(prompt).toContain('no acredita cambios guardados')
    expect(prompt).toContain(email)
  },
)
