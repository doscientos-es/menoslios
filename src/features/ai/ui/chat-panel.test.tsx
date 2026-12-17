import { useEffect, type ReactNode } from 'react'
import type * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'

const mixedScopeClient = {
  id: 'b09c0aa0-04b2-4a7a-bb51-ebc48792f843',
  tenantId: 'otro-tenant',
  name: 'Marta',
  archivedAt: null,
  email: 'marta-privada@example.test',
  phone: '699 555 444',
}

const mocks = vi.hoisted(() => ({
  messages: [] as unknown[],
  onToolCall: null as null | ((event: unknown) => void),
  output: vi.fn(),
  buttons: new Map<string, () => void>(),
  navigate: vi.fn(),
  preview: vi.fn(),
  invalidate: vi.fn(),
  stop: vi.fn(),
  setText: vi.fn(),
  saveEstimate: vi.fn(),
  saveClient: vi.fn(),
  undoClient: vi.fn(),
  pathname: '/',
  composer: { text: '', attachments: [] as unknown[], quote: undefined as unknown },
  estimates: [] as unknown[],
  clients: [] as unknown[],
  onComposerSubmit: undefined as ((event: { preventDefault: () => void }) => void) | undefined,
  onComposerSendClick: undefined as ((event: { preventDefault: () => void }) => void) | undefined,
  credits: { monthly_limit: 500, monthly_used: 24, extra_remaining: 3 } as {
    monthly_limit: number
    monthly_used: number
    extra_remaining: number
    renews_at?: string
  } | null,
  inventory: true,
  access: true,
  error: null as Error | null,
  regenerate: vi.fn(),
  clearError: vi.fn(),
  setMessages: vi.fn(),
  sendMessage: vi.fn(),
  onOpenChange: vi.fn(),
  role: 'admin',
  onFinish: null as null | ((event: unknown) => void),
  onError: null as null | (() => void),
  prepareRequest: null as
    | null
    | ((options: { messages: unknown[] }) => Promise<{ body: { messages: unknown[] } }>),
  effects: [] as Array<() => void>,
  status: 'ready' as 'ready' | 'streaming' | 'submitted',
}))
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof React>()),
  useEffect: (effect: () => void) => {
    mocks.effects.push(effect)
  },
}))
vi.mock('@ai-sdk/react', () => ({
  useChat: (options: {
    transport: { prepareSendMessagesRequest: typeof mocks.prepareRequest }
    onToolCall: (event: unknown) => void
    onFinish: (event: unknown) => void
    onError: () => void
  }) => {
    mocks.onToolCall = options.onToolCall
    mocks.onFinish = options.onFinish
    mocks.onError = options.onError
    mocks.prepareRequest = options.transport.prepareSendMessagesRequest
    return {
      messages: mocks.messages,
      error: mocks.error,
      regenerate: mocks.regenerate,
      status: mocks.status,
      addToolOutput: mocks.output,
      clearError: mocks.clearError,
      setMessages: mocks.setMessages,
      sendMessage: mocks.sendMessage,
      stop: mocks.stop,
    }
  },
}))
vi.mock('@assistant-ui/ai-sdk', () => ({
  useAISDKRuntime: () => ({
    thread: { composer: { setText: mocks.setText, getState: () => mocks.composer } },
  }),
}))
vi.mock('@assistant-ui/react', () => ({
  AssistantRuntimeProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  ComposerPrimitive: {
    Root: ({
      children,
      onSubmit,
    }: {
      children: ReactNode
      onSubmit: typeof mocks.onComposerSubmit
    }) => {
      mocks.onComposerSubmit = onSubmit
      return <div>{children}</div>
    },
    Input: () => <textarea />,
    Send: ({ onClick }: { onClick: typeof mocks.onComposerSendClick }) => {
      mocks.onComposerSendClick = onClick
      return <button>Enviar</button>
    },
  },
}))
vi.mock('@doscientos/ui', () => ({
  Button: ({
    children,
    onPress,
    'aria-label': label,
  }: {
    children: ReactNode
    onPress?: () => void
    'aria-label'?: string
  }) => {
    if (typeof children === 'string' && onPress) mocks.buttons.set(children, onPress)
    if (label && onPress) mocks.buttons.set(label, onPress)
    return <button>{children}</button>
  },
  Spinner: () => <span />,
}))
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mocks.navigate,
  useRouterState: ({ select }: { select: (state: { location: { pathname: string } }) => string }) =>
    select({ location: { pathname: mocks.pathname } }),
  Link: ({
    children,
    to,
    params,
    search,
    ...props
  }: React.ComponentProps<'a'> & {
    to: string
    params?: Record<string, string>
    search?: Record<string, string>
  }) => (
    <a
      href={
        to.replace(/\$(\w+)/g, (_, key: string) => params?.[key] ?? '') +
        (search ? `?${new URLSearchParams(search).toString()}` : '')
      }
      {...props}
    >
      {children}
    </a>
  ),
}))
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({
    invalidateQueries: mocks.invalidate,
    ensureQueryData: async () => [{ value: 'person' }],
  }),
}))
vi.mock('@/features/clients/application/client-types', () => ({
  clientTypesQuery: () => ({}),
}))
vi.mock('@/features/clients/application/save-chat-client', () => ({
  saveChatClient: mocks.saveClient,
  undoChatClient: mocks.undoClient,
}))
vi.mock('@/features/auth', () => ({
  useSession: () => ({ role: mocks.role, tenantId: 'tenant', userId: 'user' }),
  can: (role: string) => role === 'admin',
}))
vi.mock('@/features/estimates/application/save-chat-estimate', () => ({
  saveChatEstimate: mocks.saveEstimate,
  undoChatEstimate: vi.fn(),
}))
vi.mock('@/features/product-modules', () => ({ useModuleEnabled: () => mocks.inventory }))
vi.mock('../application/search-records', () => ({
  searchRecords: async () => ({ type: 'clientes', matches: [{ id: 'client-id', name: 'Marta' }] }),
}))
vi.mock('@/shared/store/store', () => ({
  newId: () => 'line-id',
  useTenantData: () => ({
    clients: mocks.clients,
    estimates: mocks.estimates,
  }),
}))
vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: 'synthetic' } } }) },
  }),
}))
vi.mock('../application/ai-access', () => ({
  useAiAccess: () => ({ data: mocks.access }),
  useAiCredits: () => ({ data: mocks.credits }),
}))
vi.mock('./estimate-suggestion-preview', () => ({
  EstimateSuggestionPreview: (props: { disabled: boolean }) => {
    mocks.preview(props)
    return <div>Vista previa</div>
  },
}))
vi.mock('./chat-attachments', () => ({
  ChatAttachments: ({ action }: { action?: React.ReactNode }) => <div>Adjuntos{action}</div>,
}))

import type { DraftTarget } from './chat-context'
import { AiChatPanel } from './chat-panel'
import { EstimateReviewsProvider, useEstimateReviews } from './estimate-reviews-context'

beforeEach(() => {
  mocks.messages = []
  mocks.effects = []
  mocks.status = 'ready'
  mocks.credits = { monthly_limit: 500, monthly_used: 24, extra_remaining: 3 }
  mocks.inventory = true
  mocks.access = true
  mocks.error = null
  mocks.role = 'admin'
  mocks.composer = { text: '', attachments: [], quote: undefined }
  mocks.estimates = []
  mocks.clients = [mixedScopeClient]
  mocks.onComposerSubmit = undefined
  mocks.onComposerSendClick = undefined
  mocks.prepareRequest = null
  mocks.buttons.clear()
  mocks.pathname = '/'
  vi.clearAllMocks()
  mocks.saveClient.mockResolvedValue({ saved: false, reason: 'No disponible' })
  mocks.saveEstimate.mockResolvedValue({ saved: false, reason: 'No disponible' })
})

function render(
  onCreateClient = vi.fn(),
  target: DraftTarget | null = null,
  completedClientProposal: { id: string; clientId: string } | null = null,
) {
  let reviews: ReturnType<typeof useEstimateReviews> = null
  function CaptureReview() {
    const current = useEstimateReviews()
    useEffect(() => {
      reviews = current
    }, [current])
    return null
  }
  const html = renderToStaticMarkup(
    <EstimateReviewsProvider>
      <CaptureReview />
      <AiChatPanel
        open
        onOpenChange={mocks.onOpenChange}
        prompt=""
        onPromptUsed={vi.fn()}
        tenantId="tenant"
        userId="user"
        onCreateClient={onCreateClient}
        completedClientProposal={completedClientProposal}
        target={target}
      />
    </EstimateReviewsProvider>,
  )
  return { html, onCreateClient, reviews: () => reviews }
}

/** Simulates the model finishing its reply: the moment Lía saves what it proposed. */
function finishReply(outcome: { isAbort?: boolean; isError?: boolean } = {}) {
  const message = [...(mocks.messages as Array<{ role: string }>)]
    .reverse()
    .find((item) => item.role === 'assistant') ?? { id: 'none', role: 'assistant', parts: [] }
  mocks.onFinish?.({ message, isAbort: false, isError: false, ...outcome })
}

it('returns matching records to the model when it requests a search', async () => {
  render()
  mocks.onToolCall?.({
    toolCall: {
      toolName: 'buscar',
      toolCallId: 'call1',
      input: { type: 'clientes', query: 'mart' },
    },
  })
  await vi.waitFor(() =>
    expect(mocks.output).toHaveBeenCalledWith({
      tool: 'buscar',
      toolCallId: 'call1',
      output: { type: 'clientes', matches: [{ id: 'client-id', name: 'Marta' }] },
    }),
  )
})

it('refreshes the credit balance after successful and failed model calls', () => {
  const { html } = render()
  expect(html).toContain('476')
  expect(html).toContain('+3 extra')
  finishReply()
  mocks.onError?.()
  expect(mocks.invalidate).toHaveBeenCalledTimes(2)
  expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ['ai-credits', 'tenant', 'user'] })
})

it('shows the next monthly renewal in Madrid without another request', () => {
  mocks.credits = {
    monthly_limit: 500,
    monthly_used: 24,
    extra_remaining: 3,
    renews_at: '2026-12-14T23:10:00+00:00',
  }
  expect(render().html).toMatch(/<time[^>]*>15 de diciembre<\/time>/)
})

it('offers starter prompts without sending them and reflects the remaining allowance', () => {
  const { html } = render()
  expect(html).toMatch(/id="menoslios-chat-title"[^>]*>Lía<\/h2>/)
  expect(html).toContain('¿En qué te echo una mano?')
  expect(html).toContain('Solicitudes disponibles')
  expect(html).toContain('value="476"')
  expect(html).toContain('max="500"')
  expect(html).toContain('Información sobre Lía y las solicitudes')
  mocks.buttons.get('Buscar un cliente')?.()
  expect(mocks.setText).toHaveBeenCalledWith('Ayúdame a buscar un cliente')
  expect(mocks.output).not.toHaveBeenCalled()
})

it('does not offer inventory suggestions when the module is unavailable', () => {
  mocks.inventory = false
  const { html } = render()
  expect(html).not.toContain('Consultar inventario')
})

it('offers the billing review to office users without sending the queue to the model', () => {
  const { html } = render()
  expect(html).toContain('Dime qué falta para facturar')
  mocks.onToolCall?.({
    toolCall: { toolName: 'mostrar_trabajos_por_facturar', toolCallId: 'billing', input: {} },
  })
  expect(mocks.output).toHaveBeenLastCalledWith({
    tool: 'mostrar_trabajos_por_facturar',
    toolCallId: 'billing',
    output: { estado: 'La tarjeta consulta los datos en la app; no se ha modificado nada.' },
  })
  mocks.role = 'user'
  expect(render().html).not.toContain('Dime qué falta para facturar')
  mocks.onToolCall?.({
    toolCall: {
      toolName: 'mostrar_trabajos_por_facturar',
      toolCallId: 'billing-unauthorized',
      input: {},
    },
  })
  expect(mocks.output).toHaveBeenLastCalledWith({
    tool: 'mostrar_trabajos_por_facturar',
    toolCallId: 'billing-unauthorized',
    output: { estado: 'No disponible con este acceso.' },
  })
})

it('handles an exhausted or unavailable allowance without inventing a balance', () => {
  mocks.credits = { monthly_limit: 0, monthly_used: 0, extra_remaining: 3 }
  expect(render().html).toContain('0 / 0')
  mocks.credits = null
  expect(render().html).toContain('No se pudo consultar el saldo')
})

it('shows the real active tool while streaming and keeps stop available', () => {
  mocks.status = 'streaming'
  mocks.messages = [
    {
      id: 'a',
      role: 'assistant',
      parts: [
        { type: 'tool-proponer_cliente', state: 'input-streaming', toolCallId: 'c', input: {} },
      ],
    },
  ]
  const { html } = render()
  expect(html).toContain('Preparando los datos del cliente…')
  expect(mocks.buttons.has('Detener respuesta')).toBe(true)
  expect(html).not.toContain('¿En qué te echo una mano?')
  mocks.buttons.get('Detener respuesta')?.()
  expect(mocks.stop).toHaveBeenCalledOnce()
})

it('only highlights the composer when an answer is pending or streaming', () => {
  const active = /class="[^"]*\blia-composer-active\b[^"]*"/u
  expect(render().html).not.toMatch(active)

  mocks.status = 'submitted'
  expect(render().html).toMatch(active)

  mocks.status = 'streaming'
  expect(render().html).toMatch(active)

  mocks.status = 'ready'
  expect(render().html).not.toMatch(active)
})

it.each(['tool-proponer_partidas', 'tool-proponer_presupuesto'] as const)(
  'shows normalized item titles and scope in the chat preview (%s)',
  (type) => {
    const line = {
      description: 'Instalación eléctrica: cableado y comprobación de los mecanismos',
      details: null,
      kind: 'labor',
      unit: 'servicio',
      quantity: 1,
      unitPriceCents: 50000,
    }
    const suggestion = { message: 'Propuesta', lines: [line] }
    mocks.messages = [
      {
        id: 'm',
        role: 'assistant',
        parts: [
          {
            type,
            state: 'input-available',
            toolCallId: 'c',
            input:
              type === 'tool-proponer_partidas'
                ? suggestion
                : { title: null, clientId: null, suggestion },
          },
        ],
      },
    ]

    render()

    expect(mocks.preview).toHaveBeenCalledWith(
      expect.objectContaining({
        suggestion: {
          ...suggestion,
          lines: [
            {
              ...line,
              description: 'Instalación eléctrica',
              details: 'cableado y comprobación de los mecanismos',
            },
          ],
        },
      }),
    )
  },
)

it('shows when a real search is running', () => {
  mocks.status = 'streaming'
  mocks.messages = [
    {
      id: 'a',
      role: 'assistant',
      parts: [
        {
          type: 'tool-buscar',
          state: 'input-available',
          toolCallId: 'c',
          input: { type: 'clientes', query: 'Mar' },
        },
      ],
    },
  ]
  expect(render().html).toContain('Consultando «Mar» en los clientes…')
})

it('hides empty search chrome when the same-turn follow-up already explains it', async () => {
  const messages = [
    {
      id: 'user',
      role: 'user',
      parts: [{ type: 'text', text: 'Prepara un presupuesto para Jaime' }],
    },
    {
      id: 'lookup',
      role: 'assistant',
      parts: [
        {
          type: 'tool-buscar',
          state: 'output-available',
          toolCallId: 'clients',
          input: { type: 'clientes', query: 'Jaime' },
          output: { type: 'clientes', matches: [] },
        },
      ],
    },
    {
      id: 'answer',
      role: 'assistant',
      parts: [{ type: 'text', text: 'No encuentro a Jaime entre tus clientes.' }],
    },
  ]
  mocks.messages = messages
  const { html } = render()
  expect(html).toContain('No encuentro a Jaime')
  expect(html).not.toContain('Resultados de búsqueda')
  expect(html).not.toContain('No encontré clientes que coincidan.')
  expect((await mocks.prepareRequest?.({ messages }))?.body.messages).toEqual(messages)
})

it('shows a single empty fallback when no answer arrives, and distinguishes search errors', () => {
  const empty = {
    type: 'tool-buscar',
    state: 'output-available',
    toolCallId: 'empty-clients',
    output: { type: 'clientes', matches: [] },
  }
  const failed = {
    type: 'tool-buscar',
    state: 'output-available',
    toolCallId: 'failed-estimates',
    output: { type: 'presupuestos', matches: [], error: 'Sin permiso' },
  }
  mocks.messages = [
    { id: 'lookup', role: 'assistant', parts: [empty, { ...empty, toolCallId: 'again' }, failed] },
  ]
  const { html } = render()
  expect(html.match(/No encontré clientes que coincidan/g)).toHaveLength(1)
  expect(html).toContain('No se pudo hacer la búsqueda.')
  expect(html).toContain('Sin permiso')
  mocks.status = 'streaming'
  expect(render().html).not.toContain('No encontré clientes que coincidan')
})

it('offers a direct material creation link for a confirmed empty inventory, even when Lía answers', () => {
  const search = {
    type: 'tool-buscar',
    state: 'output-available',
    toolCallId: 'inventory',
    input: { type: 'inventario', query: '' },
    output: { type: 'inventario', matches: [] },
  }
  mocks.messages = [
    { id: 'user', role: 'user', parts: [{ type: 'text', text: 'Consulta el inventario' }] },
    { id: 'lookup', role: 'assistant', parts: [search] },
    { id: 'answer', role: 'assistant', parts: [{ type: 'text', text: 'No hay materiales.' }] },
  ]
  const { html } = render()
  expect(html).toContain('No hay materiales.')
  expect(html).toContain('Empieza tu inventario')
  expect(html).toContain('href="/catalogo?nuevo=material"')
  expect(html).toContain('Añadir material')

  mocks.status = 'streaming'
  expect(render().html).not.toContain('Añadir material')
  mocks.status = 'ready'
  mocks.role = 'user'
  expect(render().html).not.toContain('Añadir material')
})

it('does not treat filtered searches, failed searches or superseded results as an empty inventory', () => {
  const search = {
    type: 'tool-buscar',
    state: 'output-available',
    toolCallId: 'inventory',
    input: { type: 'inventario', query: '' },
    output: { type: 'inventario', matches: [] },
  }
  const renderSearches = (...parts: unknown[]) => {
    mocks.messages = [{ id: 'lookup', role: 'assistant', parts }]
    return render().html
  }
  expect(renderSearches(search)).toContain('Aún no hay materiales en tu inventario')
  expect(
    renderSearches({ ...search, input: { type: 'inventario', query: 'tornillo' } }),
  ).not.toContain('Añadir material')
  expect(
    renderSearches({ ...search, output: { ...search.output, error: 'Sin permiso' } }),
  ).not.toContain('Añadir material')
  expect(
    renderSearches(search, {
      ...search,
      toolCallId: 'later',
      output: { type: 'inventario', matches: [{ id: '1', name: 'Tornillo' }] },
    }),
  ).not.toContain('Añadir material')
})

it('uses entity-specific labels and only the existing record and catalog routes', () => {
  mocks.messages = [
    {
      id: 'lookup',
      role: 'assistant',
      parts: [
        { type: 'clientes', id: 'client-123', name: 'Jàime Pérez' },
        { type: 'presupuestos', id: 'estimate-456', name: 'P-42 · Reparación' },
        { type: 'inventario', id: 'material-789', name: 'Pieza dañada' },
      ].map(({ type, id, name }) => ({
        type: 'tool-buscar',
        state: 'output-available',
        toolCallId: id,
        output: { type, matches: [{ id, name }] },
      })),
    },
  ]
  const { html } = render()
  expect(html).toContain('Clientes encontrados')
  expect(html).toContain('Presupuestos encontrados')
  expect(html).toContain('Materiales en inventario')
  expect(html).toContain('aria-label="Abrir cliente: Jàime Pérez"')
  expect(html).toContain('href="/clientes/client-123"')
  expect(html).toContain('href="/presupuestos/estimate-456"')
  expect(html).toContain('href="/catalogo?q=Pieza+da%C3%B1ada"')
})

it('enriches client cards only with local, accessible contact data and never sends it to the model', async () => {
  const match = { id: 'client-card', name: 'Joana Torres' }
  const archived = { id: 'archived-card', name: 'Archivo' }
  const client = {
    ...match,
    tenantId: 'tenant',
    email: '  joana@example.test  ',
    phone: '600 123 456',
  }
  mocks.clients = [
    client,
    mixedScopeClient,
    { ...archived, tenantId: 'tenant', archivedAt: '2026-01-01', email: 'archivo@example.test' },
  ]
  const messages = [
    {
      id: 'lookup',
      role: 'assistant',
      parts: [
        {
          type: 'tool-buscar',
          state: 'output-available',
          toolCallId: 'contacts',
          output: {
            type: 'clientes',
            matches: [match, { id: mixedScopeClient.id, name: mixedScopeClient.name }, archived],
            truncated: true,
          },
        },
      ],
    },
  ]
  mocks.messages = messages
  const { html } = render()
  expect(html).toContain('aria-label="Abrir cliente: Joana Torres"')
  expect(html).toContain('aria-describedby=')
  expect(html).toContain('>JT</span>')
  expect(html).toContain('>joana@example.test</span>')
  expect(html).toContain('>600 123 456</span>')
  expect(html).toContain('Mostrando 3.')
  expect(html).toContain('aria-label="Abrir cliente: Marta"')
  expect(html).not.toContain('marta-privada@example.test')
  expect(html).not.toContain('archivo@example.test')
  expect((await mocks.prepareRequest?.({ messages }))?.body.messages).toEqual(messages)

  mocks.role = 'user'
  expect(render().html).not.toContain('joana@example.test')
})

it('renders assistant markdown without exposing reasoning', () => {
  mocks.messages = [
    {
      id: 'a',
      role: 'assistant',
      parts: [
        { type: 'reasoning', text: 'Comprobando datos' },
        { type: 'text', text: 'Revisa **este dato**.' },
      ],
    },
  ]
  const { html } = render()
  expect(html).toContain('<details')
  expect(html).not.toContain('Ver razonamiento')
  expect(html).not.toContain('Comprobando datos')
  expect(html).toContain('<strong>este dato</strong>')
})

it('sends a fresh context after the client proposal was saved', async () => {
  const messages = [
    { id: 'old', role: 'user', parts: [{ type: 'text', text: 'Crea un cliente' }] },
    {
      id: 'assistant',
      role: 'assistant',
      parts: [
        {
          type: 'tool-proponer_cliente',
          toolCallId: 'call',
          state: 'output-available',
          input: { name: 'Marta' },
          output: {},
        },
      ],
    },
    { id: 'new', role: 'user', parts: [{ type: 'text', text: 'Otra tarea' }] },
  ]
  mocks.messages = messages
  render(vi.fn(), null, { id: 'call', clientId: '53dc7a50-4448-487b-ad1b-2d27cfdb8a22' })
  mocks.effects.forEach((effect) => effect())
  const request = await mocks.prepareRequest?.({ messages })
  expect(request?.body.messages).toEqual([messages[2]])
})

it('resumes the original request once after the proposed client is saved', () => {
  const clientId = '53dc7a50-4448-487b-ad1b-2d27cfdb8a22'
  mocks.messages = [
    {
      id: 'user',
      role: 'user',
      parts: [{ type: 'text', text: 'Crea Alberto y un presupuesto de 140 €' }],
    },
    {
      id: 'assistant',
      role: 'assistant',
      parts: [
        {
          type: 'tool-proponer_cliente',
          toolCallId: 'call',
          state: 'output-available',
          input: {
            name: 'Alberto',
            phone: '65535422',
            taxId: null,
            email: null,
            address: null,
            continuar: true,
          },
          output: { estado: 'pendiente' },
        },
      ],
    },
  ]
  render(vi.fn(), null, { id: 'call', clientId })
  mocks.effects.forEach((effect) => effect())
  mocks.effects.forEach((effect) => effect())
  expect(mocks.setMessages).toHaveBeenCalledOnce()
  expect(mocks.setMessages.mock.calls[0]?.[0][1].parts[0].output).toEqual({
    estado: 'cliente_guardado',
    clientId,
  })
  expect(mocks.sendMessage).toHaveBeenCalledOnce()
  expect(mocks.onOpenChange).toHaveBeenCalledWith(true, false)
})

it('does not resume when the client form was cancelled or only the client was requested', () => {
  const clientId = '53dc7a50-4448-487b-ad1b-2d27cfdb8a22'
  mocks.messages = [
    { id: 'user', role: 'user', parts: [{ type: 'text', text: 'Crea Alberto' }] },
    {
      id: 'assistant',
      role: 'assistant',
      parts: [
        {
          type: 'tool-proponer_cliente',
          toolCallId: 'call',
          state: 'output-available',
          input: {
            name: 'Alberto',
            phone: null,
            taxId: null,
            email: null,
            address: null,
            continuar: false,
          },
          output: { estado: 'pendiente' },
        },
      ],
    },
  ]
  render()
  mocks.effects.forEach((effect) => effect())
  expect(mocks.sendMessage).not.toHaveBeenCalled()
  mocks.effects = []
  render(vi.fn(), null, { id: 'call', clientId })
  mocks.effects.forEach((effect) => effect())
  expect(mocks.setMessages).toHaveBeenCalledOnce()
  expect(mocks.sendMessage).not.toHaveBeenCalled()
})

it.each([
  { incomplete: false, resets: true },
  { incomplete: true, resets: false },
])(
  'only resets an estimate proposal when all lines were applied: $incomplete',
  async ({ incomplete, resets }) => {
    const line = {
      description: 'Pintar',
      details: null,
      kind: 'labor',
      unit: 'h',
      quantity: 1,
      unitPriceCents: 1000,
    }
    const messages = [
      { id: 'old', role: 'user', parts: [{ type: 'text', text: 'Prepara partidas' }] },
      {
        id: 'assistant',
        role: 'assistant',
        parts: [
          {
            type: 'tool-proponer_partidas',
            toolCallId: 'estimate',
            state: 'output-available',
            input: {
              message: 'Propuesta',
              lines: incomplete ? [line, { ...line, unitPriceCents: null }] : [line],
            },
            output: {},
          },
        ],
      },
      { id: 'new', role: 'user', parts: [{ type: 'text', text: 'Otra tarea' }] },
    ]
    mocks.messages = messages
    const target = {
      estimate: {
        id: 'draft',
        tenantId: 'tenant',
        status: 'draft',
        lines: [],
        documentFormat: 'table',
        title: '',
        number: '',
        clientId: '',
      },
      isNew: true,
      apply: vi.fn(),
    } as unknown as DraftTarget
    render(vi.fn(), target)
    const preview = mocks.preview.mock.calls.at(-1)?.[0] as { onApply: () => void }
    preview.onApply()
    preview.onApply()
    expect(target.apply).toHaveBeenCalledOnce()
    const request = await mocks.prepareRequest?.({ messages })
    expect(request?.body.messages).toEqual(resets ? [messages[2]] : messages)
  },
)

const proposedClient = (continuar: boolean) => [
  { id: 'user', role: 'user', parts: [{ type: 'text', text: 'Crea Alberto y un presupuesto' }] },
  {
    id: 'assistant',
    role: 'assistant',
    parts: [
      {
        type: 'tool-proponer_cliente',
        toolCallId: 'call',
        state: 'output-available',
        input: {
          name: 'Alberto',
          phone: '65535422',
          taxId: null,
          email: null,
          address: null,
          continuar,
        },
        output: { estado: 'pendiente' },
      },
    ],
  },
]

it('creates a valid new client directly and resumes the original request once', async () => {
  const clientId = '53dc7a50-4448-487b-ad1b-2d27cfdb8a22'
  mocks.saveClient.mockResolvedValue({ saved: true, id: clientId })
  mocks.messages = proposedClient(true)
  const { onCreateClient } = render()
  finishReply()
  finishReply()
  await vi.waitFor(() => expect(mocks.saveClient).toHaveBeenCalledOnce())
  expect(mocks.saveClient.mock.calls[0]?.[0]).toMatchObject({
    proposal: { name: 'Alberto', phone: '65535422' },
    kind: 'person',
  })
  expect(onCreateClient).not.toHaveBeenCalled()
  // The next render receives the id the assistant just created and continues once.
  mocks.effects = []
  render(vi.fn(), null, { id: 'call', clientId })
  mocks.effects.forEach((effect) => effect())
  mocks.effects.forEach((effect) => effect())
  expect(mocks.sendMessage).toHaveBeenCalledOnce()
  expect(mocks.saveClient).toHaveBeenCalledOnce()
})

it('falls back to the review form when the client cannot be created safely', async () => {
  mocks.saveClient.mockResolvedValue({ saved: false, reason: 'Duplicado' })
  mocks.messages = proposedClient(true)
  const { onCreateClient } = render()
  finishReply()
  await vi.waitFor(() =>
    expect(onCreateClient).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Alberto' }),
      'call',
    ),
  )
  expect(mocks.sendMessage).not.toHaveBeenCalled()
})

it('shows a created client with open, estimate and undo actions', () => {
  const clientId = '53dc7a50-4448-487b-ad1b-2d27cfdb8a22'
  mocks.messages = [
    {
      id: 'a',
      role: 'assistant',
      parts: [
        {
          type: 'tool-proponer_cliente',
          toolCallId: 'call',
          state: 'output-available',
          input: { name: 'Alberto', phone: null, taxId: null, email: null, address: null },
          output: { estado: 'cliente_guardado', clientId },
        },
      ],
    },
  ]
  const { html } = render()
  expect(html).toContain('Cliente creado: Alberto')
  expect(html).toContain(`href="/clientes/${clientId}"`)
  expect(html).toContain('Crear presupuesto')
  mocks.undoClient.mockReturnValue({ undone: true })
  mocks.buttons.get('Deshacer')?.()
  expect(mocks.undoClient).toHaveBeenCalledWith(clientId)
})

const completeEstimate = {
  id: 'assistant',
  role: 'assistant',
  parts: [
    {
      type: 'tool-proponer_presupuesto',
      toolCallId: 'estimate',
      state: 'output-available',
      input: {
        title: 'Reforma',
        clientId: 'b09c0aa0-04b2-4a7a-bb51-ebc48792f843',
        suggestion: {
          message: 'Propuesta',
          lines: [
            {
              description: 'Pintar',
              details: null,
              kind: 'labor',
              unit: 'h',
              quantity: 1,
              unitPriceCents: 1000,
            },
          ],
        },
      },
      output: {},
    },
  ],
}

it('offers quick actions for the client open on screen', () => {
  const clientId = '53dc7a50-4448-487b-ad1b-2d27cfdb8a22'
  mocks.clients = [{ id: clientId, tenantId: 'tenant', name: 'Alberto' }]
  mocks.pathname = `/clientes/${clientId}`
  const { html } = render()
  expect(html).toContain('Crearle un presupuesto')
  expect(html).toContain('Dime su contacto')
})

it('shows the plan of a request with several steps while the second one is pending', () => {
  mocks.messages = proposedClient(true)
  const { html } = render()
  expect(html).toContain('aria-label="Plan de la tarea"')
  expect(html).toContain('Cliente: Alberto')
  expect(html).toContain('Presupuesto')
  expect(html).toContain('Revisar')
})

it('shows no plan for a single-step request', () => {
  mocks.messages = proposedClient(false)
  expect(render().html).not.toContain('Plan de la tarea')
})

it('saves a complete new estimate as a draft once, without sending it', async () => {
  mocks.saveEstimate.mockResolvedValue({ saved: true, id: 'draft-id' })
  mocks.messages = [
    { id: 'user', role: 'user', parts: [{ type: 'text', text: 'Presupuesto' }] },
    completeEstimate,
  ]
  render()
  finishReply()
  finishReply()
  await vi.waitFor(() => expect(mocks.saveEstimate).toHaveBeenCalledOnce())
  expect(mocks.saveEstimate.mock.calls[0]?.[0]).toMatchObject({
    proposal: { title: 'Reforma' },
    tenantId: 'tenant',
  })
})

it('saves nothing when the reply was stopped or failed', () => {
  mocks.messages = [
    { id: 'user', role: 'user', parts: [{ type: 'text', text: 'Presupuesto' }] },
    completeEstimate,
  ]
  render()
  finishReply({ isAbort: true })
  finishReply({ isError: true })
  expect(mocks.saveEstimate).not.toHaveBeenCalled()
})

it('survives a failed draft save without an unhandled rejection', async () => {
  const unhandled = vi.fn()
  process.once('unhandledRejection', unhandled)
  mocks.saveEstimate.mockRejectedValue(new Error('offline'))
  mocks.messages = [
    { id: 'user', role: 'user', parts: [{ type: 'text', text: 'Presupuesto' }] },
    completeEstimate,
  ]
  render()
  finishReply()
  await vi.waitFor(() => expect(mocks.saveEstimate).toHaveBeenCalledOnce())
  await new Promise((resolve) => setTimeout(resolve, 10))
  process.off('unhandledRejection', unhandled)
  expect(unhandled).not.toHaveBeenCalled()
})

it('does not save an estimate while an estimate is open in the editor', () => {
  mocks.messages = [
    { id: 'user', role: 'user', parts: [{ type: 'text', text: 'Presupuesto' }] },
    completeEstimate,
  ]
  const target = {
    estimate: { id: 'open', tenantId: 'tenant', status: 'draft', lines: [] },
    isNew: false,
    apply: vi.fn(),
  } as unknown as DraftTarget
  render(vi.fn(), target)
  finishReply()
  expect(mocks.saveEstimate).not.toHaveBeenCalled()
})

it('shows proposed client data and opens the real form only on confirmation', () => {
  const proposal = { name: 'Marta', email: null, phone: null, taxId: null, address: null }
  mocks.messages = [
    {
      id: 'a',
      role: 'assistant',
      parts: [
        {
          type: 'tool-proponer_cliente',
          toolCallId: 'call',
          state: 'output-available',
          input: proposal,
          output: {},
        },
      ],
    },
  ]
  const { html, onCreateClient } = render()
  expect(html).toContain('Nuevo cliente: Marta')
  expect(onCreateClient).not.toHaveBeenCalled()
  mocks.buttons.get('Revisar formulario')?.()
  expect(onCreateClient).toHaveBeenCalledWith(proposal, 'call')
})

it('opens a new editor on review with an opaque reference and no changes to the current draft', () => {
  const proposal = {
    title: 'Reforma',
    clientId: 'b09c0aa0-04b2-4a7a-bb51-ebc48792f843',
    suggestion: { message: 'Propuesta', lines: [] },
  }
  mocks.messages = [
    {
      id: 'a',
      role: 'assistant',
      parts: [
        {
          type: 'tool-proponer_presupuesto',
          toolCallId: 'call',
          state: 'output-available',
          input: proposal,
          output: {},
        },
      ],
    },
  ]
  const apply = vi.fn()
  const target = {
    estimate: { id: 'existing', number: 'P-1', title: 'Anterior' },
    apply,
    isNew: false,
  } as unknown as DraftTarget
  render(vi.fn(), target)
  expect(mocks.navigate).not.toHaveBeenCalled()
  expect(mocks.preview).toHaveBeenLastCalledWith(
    expect.objectContaining({
      review: expect.objectContaining({
        title: 'Reforma',
        onOpen: expect.any(Function),
      }),
    }),
  )
  const details = mocks.preview.mock.lastCall?.[0].review as { onOpen: () => void }
  details.onOpen()
  details.onOpen()
  expect(mocks.navigate).toHaveBeenCalledWith({
    to: '/presupuestos/nuevo',
    search: { review: 'line-id', clientId: '', title: '', format: 'table', purpose: 'work' },
  })
  expect(apply).not.toHaveBeenCalled()

  mocks.role = 'user'
  render(vi.fn(), target)
  expect(mocks.preview).toHaveBeenLastCalledWith(
    expect.objectContaining({
      review: { title: 'Reforma', onOpen: undefined },
      blockedReason: 'No tienes permiso para crear presupuestos.',
    }),
  )
})

it('deduplicates only the settled proposal note and routine copy and hides the idle spinner for a ready card', () => {
  const note = 'El acceso a la caldera está por confirmar.'
  const question = '¿Puedes confirmar si hay ascensor?'
  const modelText = [
    { type: 'text', text: 'Aquí tienes la propuesta.' },
    { type: 'text', text: note },
    { type: 'text', text: question },
    { type: 'text', text: 'Incluye hasta 20 € de desplazamiento.' },
  ]
  mocks.status = 'streaming'
  mocks.messages = [
    {
      id: 'proposal-turn',
      role: 'assistant',
      parts: [
        ...modelText,
        {
          type: 'tool-proponer_presupuesto',
          state: 'input-available',
          toolCallId: 'draft',
          input: { title: 'Revisión', clientId: null, suggestion: { message: note, lines: [] } },
        },
      ],
    },
  ]
  const { html } = render()
  expect(html).not.toContain('Aquí tienes la propuesta.')
  expect(html).not.toContain('El acceso a la caldera está por confirmar.')
  expect(mocks.preview).toHaveBeenCalledWith(
    expect.objectContaining({ suggestion: { message: note, lines: [] } }),
  )
  expect(html).toContain(question)
  expect(html).toContain('Incluye hasta 20 €')
  expect(html).not.toContain('Pensando…')
  expect(html).toContain('Vista previa')
})

it('keeps explicit tool validation failure and useful text distinguishable', () => {
  mocks.messages = [
    {
      id: 'invalid',
      role: 'assistant',
      parts: [
        { type: 'text', text: 'Aquí tienes la propuesta.' },
        {
          type: 'tool-proponer_partidas',
          toolCallId: 'invalid',
          state: 'output-error',
          errorText: 'private tool details',
        },
      ],
    },
  ]
  const { html } = render()
  expect(html).toContain('Aquí tienes la propuesta.')
  expect(html).toContain('No se pudo preparar una propuesta válida.')
  expect(html).not.toContain('private tool details')
  expect(html).not.toContain('Vista previa')
})

it('offers the real create flow for standalone lines and stages the complete proposal without a client', () => {
  const suggestion = {
    message: 'Revisión',
    lines: [
      {
        description: 'Revisión de caldera',
        details: null,
        kind: 'labor',
        unit: 'hora',
        quantity: 2,
        unitPriceCents: 5500,
      },
    ],
  }
  mocks.messages = [
    {
      id: 'answer',
      role: 'assistant',
      parts: [
        {
          type: 'tool-proponer_partidas',
          toolCallId: 'lines',
          state: 'output-available',
          input: suggestion,
          output: {},
        },
      ],
    },
  ]
  const mounted = render()
  mocks.effects.forEach((effect) => effect())
  const preview = mocks.preview.mock.lastCall?.[0]
  expect(preview.review).toMatchObject({
    onOpen: expect.any(Function),
  })
  preview.review.onOpen()
  expect(mocks.navigate).toHaveBeenCalledWith({
    to: '/presupuestos/nuevo',
    search: { review: 'line-id', clientId: '', title: '', format: 'table', purpose: 'work' },
  })
  const review = mounted.reviews()?.byDraftId('line-id')
  expect(review).toMatchObject({
    source: 'editor',
    saved: false,
    proposal: { title: 'Revisión de caldera', clientId: null, suggestion },
  })
  expect(mocks.saveEstimate).not.toHaveBeenCalled()

  mocks.role = 'user'
  render()
  expect(mocks.preview.mock.lastCall?.[0]).toMatchObject({
    blockedReason: expect.stringContaining('No tienes permiso'),
  })
})

it('does not expose the chat without AI access', () => {
  mocks.access = false
  expect(render().html).toBe('')
})

it('explains exhausted requests without offering a duplicate attempt', () => {
  mocks.error = new Error('{"error":"limit_reached"}')
  mocks.messages = [{ id: 'u', role: 'user', parts: [{ type: 'text', text: 'Hola' }] }]
  const { html } = render()
  expect(html).toContain('Has agotado las solicitudes')
  expect(html).not.toContain('Reintentar')
})

it('offers a manual retry for a failed turn without creating another entry', () => {
  mocks.error = new Error('Network error')
  mocks.messages = [{ id: 'u', role: 'user', parts: [{ type: 'text', text: 'Hola' }] }]
  expect(render().html).toContain('Reintentar')
  mocks.buttons.get('Reintentar')?.()
  expect(mocks.regenerate).toHaveBeenCalledOnce()
})

it('lets users recover the text from a rejected photo and dismiss the error', () => {
  mocks.error = new Error('{"error":"invalid_attachment"}')
  mocks.messages = [{ id: 'u', role: 'user', parts: [{ type: 'text', text: 'Mira esta foto' }] }]
  expect(render().html).toContain('No se pudo procesar un adjunto')
  mocks.buttons.get('Cerrar aviso de error')?.()
  expect(mocks.clearError).toHaveBeenCalledOnce()
  mocks.buttons.get('Recuperar texto')?.()
  expect(mocks.setText).toHaveBeenCalledWith('Mira esta foto')
  expect(mocks.setMessages).toHaveBeenCalledOnce()
})

it('keeps a dismissed failed turn out of the next request', async () => {
  mocks.error = new Error('{"error":"invalid_attachment"}')
  const failed = { id: 'u', role: 'user', parts: [{ type: 'text', text: 'Mensaje fallido' }] }
  const replacement = { id: 'v', role: 'user', parts: [{ type: 'text', text: 'Mensaje nuevo' }] }
  mocks.messages = [failed]
  render()
  mocks.buttons.get('Cerrar aviso de error')?.()
  const request = await mocks.prepareRequest?.({ messages: [failed, replacement] })
  expect(request?.body.messages).toEqual([replacement])
})

it('shows partial answer text while streaming without the generic loading message', () => {
  mocks.status = 'streaming'
  mocks.messages = [
    {
      id: 'a',
      role: 'assistant',
      parts: [{ type: 'text', state: 'streaming', text: 'Texto parcial' }],
    },
  ]
  const { html } = render()
  expect(html).toContain('Texto parcial')
  expect(html).toContain('data-streaming-cursor')
  expect(html).not.toContain('Pensando…')
})

it('keeps finished lookups visible while the assistant is still thinking', () => {
  mocks.status = 'streaming'
  mocks.messages = [
    { id: 'u', role: 'user', parts: [{ type: 'text', text: 'busca a Ana' }] },
    {
      id: 'a',
      role: 'assistant',
      parts: [
        {
          type: 'tool-buscar',
          state: 'output-available',
          toolCallId: 'c',
          input: { type: 'clientes', query: 'Ana' },
          output: { type: 'clientes', matches: [{ id: '1', name: 'Ana' }] },
        },
      ],
    },
  ]
  const { html } = render()
  expect(html).toContain('Consultó «Ana» en los clientes · 1 resultado')
  expect(html).toContain('Pensando…')
})

it('only handles a plain user submit and never sends from the chat', async () => {
  mocks.messages = [
    { id: 'u', role: 'user', parts: [{ type: 'text', text: 'Prepara presupuesto' }] },
    {
      id: 'a',
      role: 'assistant',
      parts: [
        { type: 'text', text: 'Guárdalo' },
        {
          type: 'tool-proponer_presupuesto',
          toolCallId: 'call',
          state: 'output-available',
          input: {
            title: 'Instalación',
            clientId: '529c0e17-7e0b-4475-91bc-b111b4ffc278',
            suggestion: {
              message: 'Propuesta',
              lines: [
                {
                  description: 'Instalar',
                  kind: 'labor',
                  unit: 'hora',
                  quantity: 1,
                  unitPriceCents: 1000,
                  details: null,
                },
              ],
            },
          },
          output: {},
        },
      ],
    },
  ]
  mocks.composer = { text: 'Guárdalo', attachments: [{ name: 'Foto' }], quote: undefined }
  mocks.estimates = [{ id: 'line-id', tenantId: 'tenant', status: 'draft' }]
  mocks.saveEstimate.mockResolvedValue({ saved: true, id: 'line-id' })
  render()
  const event = { preventDefault: vi.fn() }
  mocks.onComposerSubmit?.(event)
  expect(event.preventDefault).toHaveBeenCalledOnce()
  expect(mocks.saveEstimate).not.toHaveBeenCalled()
  expect(mocks.navigate).not.toHaveBeenCalled()

  mocks.composer = { text: 'Envíalo', attachments: [], quote: undefined }
  mocks.onComposerSendClick?.(event)
  expect(mocks.navigate).not.toHaveBeenCalled()

  mocks.composer.text = 'Guárdalo'
  mocks.onComposerSubmit?.(event)
  mocks.onComposerSendClick?.(event)
  expect(mocks.saveEstimate).toHaveBeenCalledOnce()
  expect(mocks.saveEstimate).toHaveBeenCalledWith(
    expect.objectContaining({ draftId: 'line-id', tenantId: 'tenant', userId: 'user' }),
  )
  await vi.waitFor(() => expect(mocks.setText).toHaveBeenCalledWith(''))

  mocks.composer.text = 'Envíalo'
  mocks.onComposerSendClick?.(event)
  expect(mocks.navigate).toHaveBeenCalledWith({
    href: '/presupuestos/line-id?revisarEnvio=true',
  })
  expect(mocks.saveEstimate).toHaveBeenCalledOnce()
})
