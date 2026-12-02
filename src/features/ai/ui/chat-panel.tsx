import { useChat } from '@ai-sdk/react'
import { useAISDKRuntime } from '@assistant-ui/ai-sdk'
import { AssistantRuntimeProvider, ComposerPrimitive } from '@assistant-ui/react'
import { Button } from '@doscientos/ui'
import { ArrowDown, ArrowUp, DotsThree, NotePencil, Stop, X } from '@phosphor-icons/react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls } from 'ai'
import { useEffect, useMemo, useRef, useState, type SyntheticEvent } from 'react'

import { can, useSession } from '@/features/auth'
import { clientTypesQuery } from '@/features/clients/application/client-types'
import { saveChatClient, undoChatClient } from '@/features/clients/application/save-chat-client'
import {
  saveChatEstimate,
  undoChatEstimate,
} from '@/features/estimates/application/save-chat-estimate'
import { useModuleEnabled } from '@/features/product-modules'
import { formatEuros } from '@/shared/domain/money'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { newId, useTenantData } from '@/shared/store/store'

import { useAiAccess, useAiCredits } from '../application/ai-access'
import { chatContextWindow } from '../application/chat-context-window'
import { chatFailure, isNearChatEnd } from '../application/chat-feedback'
import { clearChatHistory, persistChatHistory, readChatHistory } from '../application/chat-history'
import { chatPlan } from '../application/chat-plan'
import { confirmClientProposal } from '../application/client-continuation'
import { draftIsUntouched } from '../application/draft-untouched'
import { screenFocus } from '../application/screen-focus'
import { searchRecords } from '../application/search-records'
import { latestEstimateProposal, typedEstimateCommand } from '../application/typed-estimate-command'
import {
  catalogCreateProposalSchema,
  catalogPriceProposalSchema,
  catalogReferenceProposalSchema,
  clientProposalSchema,
  clientSavedOutputSchema,
  clientEditProposalSchema,
  applyEstimateLineEdit,
  estimateDraftProposalSchema,
  estimateLineEditSchema,
  inventoryProposalSchema,
  searchRecordsSchema,
  showWorkBillingSchema,
  type ClientProposal,
  type EstimateDraftProposal,
} from '../domain/chat-tools'
import { applyChatTranscripts, chatTranscriptSchema } from '../domain/chat-transcript'
import { appendEstimateSuggestion, estimateSuggestionSchema } from '../domain/suggestions'
import { CatalogBatchProposal } from './catalog-batch-proposal'
import { CatalogReferenceProposal } from './catalog-reference-proposal'
import { ChatAttachments } from './chat-attachments'
import type { DraftTarget } from './chat-context'
import { mergeDictation } from './chat-dictation-speech'
import {
  ChatActivity,
  ChatPlan,
  ChatCredits,
  ChatMessage,
  ChatProposal,
  ChatWelcome,
} from './chat-presentation'
import {
  ChatSearchResults,
  emptyInventorySearches,
  emptySearchFallbacks,
} from './chat-search-results'
import { ChatWorkBillingCard } from './chat-work-billing-card'
import { repeatsEstimateProposal, visibleProposalNotes } from './estimate-proposal-presentation'
import { useEstimateReviews } from './estimate-reviews-context'
import { EstimateSuggestionPreview } from './estimate-suggestion-preview'
import { RecordProposal } from './record-proposal'

export function AiChatPanel({
  open,
  mobile = false,
  onOpenChange,
  prompt,
  onPromptUsed,
  tenantId,
  userId,
  onCreateClient,
  completedClientProposal,
  target,
}: {
  open: boolean
  mobile?: boolean
  onOpenChange: (open: boolean, restoreFocus?: boolean) => void
  prompt: string
  onPromptUsed: () => void
  tenantId: string
  userId: string
  onCreateClient: (proposal: ClientProposal, proposalId: string) => void
  completedClientProposal: { id: string; clientId: string } | null
  target: DraftTarget | null
}) {
  const access = useAiAccess(tenantId, userId)
  const credits = useAiCredits(tenantId, access.data ? userId : undefined)
  const queryClient = useQueryClient()
  const estimateReviews = useEstimateReviews()
  const data = useTenantData()
  const session = useSession()
  const canReviewWorkBilling =
    session?.tenantId === tenantId &&
    session.userId === userId &&
    can(session.role, 'invoices:write')
  const procurement = useModuleEnabled(tenantId, 'procurement')
  const [applied, setApplied] = useState<Set<string>>(() => new Set())
  const [applyError, setApplyError] = useState('')
  const [preparingAttachments, setPreparingAttachments] = useState(false)
  const [dictationOpen, setDictating] = useState(false)
  const [previousOpen, setPreviousOpen] = useState(open)
  if (open !== previousOpen) {
    setPreviousOpen(open)
    setDictating(false)
  }
  const dictating = open && dictationOpen
  const [savingEstimate, setSavingEstimate] = useState(false)
  const [estimateCommand, setEstimateCommand] = useState<{ message: string; id?: string } | null>(
    null,
  )
  const savingEstimateRef = useRef(false)
  const autoSavedProposals = useRef(new Set<string>())
  const autoSavedClients = useRef(new Set<string>())
  const [autoSavedClient, setAutoSavedClient] = useState<{ id: string; clientId: string } | null>(
    null,
  )
  const [undoneClients, setUndoneClients] = useState<ReadonlySet<string>>(() => new Set())
  const [undoneDrafts, setUndoneDrafts] = useState<ReadonlySet<string>>(() => new Set())
  const [addedEstimateLines, setAddedEstimateLines] = useState<
    ReadonlyMap<string, { draftId: string; isNew: boolean }>
  >(() => new Map())
  const addedEstimateCalls = useRef(new Set<string>())
  const messagesRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const optionsRef = useRef<HTMLDetailsElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const stickToLatest = useRef(true)
  const scrollPosition = useRef(0)
  const lastSent = useRef<string | null>(null)
  const [showLatest, setShowLatest] = useState(false)
  const latest = useRef(data)
  const targetRef = useRef(target)
  const completedProposals = useRef(new Set<string>())
  const continuedClients = useRef(new Set<string>())
  const continuingClient = useRef<string | null>(null)
  const transcripts = useRef(new Map<string, string>())
  const dismissedFailedTurns = useRef(new Set<string>())
  const historyScope = `${tenantId}:${userId}`
  const [restoredMessages] = useState(() => readChatHistory(historyScope))
  useEffect(() => {
    latest.current = data
    targetRef.current = target
  }, [data, target])
  const navigate = useNavigate()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const openScreen = screenFocus(pathname, data, tenantId)

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: '/api/ai_chat',
        prepareSendMessagesRequest: async ({ messages }) => {
          const { data: session } = await createBrowserSupabaseClient().auth.getSession()
          if (!session.session) throw new Error('Tu sesión ha caducado. Vuelve a iniciar sesión.')
          const bounded = chatContextWindow(
            applyChatTranscripts(
              messages.filter((message) => !dismissedFailedTurns.current.has(message.id)),
              transcripts.current,
            ),
            completedProposals.current,
          )
          const focus =
            typeof window === 'undefined'
              ? null
              : screenFocus(window.location.pathname, latest.current, tenantId)
          const estimate = targetRef.current?.estimate
          const context = estimate
            ? {
                id: estimate.id,
                title: estimate.title.slice(0, 200),
                number: estimate.number.slice(0, 100),
                clientName:
                  latest.current.clients
                    .find((client) => client.id === estimate.clientId)
                    ?.name.slice(0, 200) ?? null,
                lines: estimate.lines.slice(0, 10).map((line) => ({
                  id: line.id,
                  description: line.description.slice(0, 200),
                  quantity: line.quantity,
                  unit: line.unit,
                  unitPriceCents: line.unitPriceCents,
                })),
                moreLines: estimate.lines.length > 10,
              }
            : null
          return {
            body: {
              tenantId,
              messages: bounded,
              context,
              ...(focus ? { focus } : {}),
            },
            headers: { Authorization: `Bearer ${session.session.access_token}` },
          }
        },
      }),
    [tenantId],
  )
  const chat = useChat({
    messages: restoredMessages,
    transport,
    onData: (part) => {
      if (part.type !== 'data-transcription') return
      const transcript = chatTranscriptSchema.safeParse(part.data)
      if (!transcript.success) return
      const cache = transcripts.current
      cache.set(transcript.data.messageId, transcript.data.text)
      const oldest = cache.keys().next().value
      if (cache.size > 20 && oldest) cache.delete(oldest)
    },
    onFinish: () => {
      void queryClient.invalidateQueries({ queryKey: ['ai-credits', tenantId, userId] })
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: ['ai-credits', tenantId, userId] })
    },
    sendAutomaticallyWhen: ({ messages }) => {
      const parts = messages.at(-1)?.parts ?? []
      const sinceUser = [...messages].reverse().findIndex((message) => message.role === 'user')
      const searchCount = messages
        .slice(sinceUser < 0 ? 0 : messages.length - sinceUser)
        .flatMap((message) => message.parts)
        .filter((part) => part.type === 'tool-buscar').length
      return (
        searchCount <= 4 &&
        parts.some((part) => part.type === 'tool-buscar') &&
        !parts.some(
          (part) =>
            (part.type === 'tool-proponer_cliente' &&
              !(
                part.state === 'output-available' &&
                clientSavedOutputSchema.safeParse(part.output).success
              )) ||
            part.type === 'tool-proponer_edicion_cliente' ||
            part.type === 'tool-proponer_stock' ||
            part.type === 'tool-proponer_materiales' ||
            part.type === 'tool-proponer_referencia_catalogo' ||
            part.type === 'tool-proponer_precios_catalogo' ||
            part.type === 'tool-proponer_edicion_partida' ||
            part.type === 'tool-proponer_partidas' ||
            part.type === 'tool-proponer_presupuesto' ||
            part.type === 'tool-mostrar_trabajos_por_facturar',
        ) &&
        lastAssistantMessageIsCompleteWithToolCalls({ messages })
      )
    },
    onToolCall: ({ toolCall }) => {
      if (toolCall.toolName === 'mostrar_trabajos_por_facturar') {
        void chat.addToolOutput({
          tool: toolCall.toolName,
          toolCallId: toolCall.toolCallId,
          output: {
            estado:
              canReviewWorkBilling && showWorkBillingSchema.safeParse(toolCall.input).success
                ? 'La tarjeta consulta los datos en la app; no se ha modificado nada.'
                : 'No disponible con este acceso.',
          },
        })
        return
      }
      if (
        toolCall.toolName === 'proponer_cliente' ||
        toolCall.toolName === 'proponer_edicion_cliente' ||
        toolCall.toolName === 'proponer_stock' ||
        toolCall.toolName === 'proponer_materiales' ||
        toolCall.toolName === 'proponer_referencia_catalogo' ||
        toolCall.toolName === 'proponer_precios_catalogo' ||
        toolCall.toolName === 'proponer_edicion_partida' ||
        toolCall.toolName === 'proponer_partidas' ||
        toolCall.toolName === 'proponer_presupuesto'
      ) {
        void chat.addToolOutput({
          tool: toolCall.toolName,
          toolCallId: toolCall.toolCallId,
          output: { estado: 'Propuesta pendiente de revisión; no se ha guardado ni aplicado.' },
        })
        return
      }
      if (toolCall.toolName !== 'buscar') return
      const parsed = searchRecordsSchema.safeParse(toolCall.input)
      if (!parsed.success) {
        void chat.addToolOutput({
          tool: 'buscar',
          toolCallId: toolCall.toolCallId,
          output: { type: 'clientes', matches: [], error: 'Búsqueda no válida' },
        })
        return
      }
      const { type } = parsed.data
      const permission =
        type === 'clientes'
          ? 'clients:read'
          : type === 'presupuestos'
            ? 'estimates:read'
            : 'catalog:read'
      if (!can(session?.role, permission) || (type === 'inventario' && !procurement)) {
        void chat.addToolOutput({
          tool: 'buscar',
          toolCallId: toolCall.toolCallId,
          output: {
            type,
            matches: [],
            error:
              type === 'inventario' && !procurement
                ? 'Módulo de inventario no disponible'
                : 'Sin permiso',
          },
        })
        return
      }
      void searchRecords(createBrowserSupabaseClient(), tenantId, parsed.data)
        .then((output) =>
          chat.addToolOutput({ tool: 'buscar', toolCallId: toolCall.toolCallId, output }),
        )
        .catch(() =>
          chat.addToolOutput({
            tool: 'buscar',
            toolCallId: toolCall.toolCallId,
            output: { type, matches: [], error: 'No se pudieron consultar los datos actuales.' },
          }),
        )
    },
  })
  const runtime = useAISDKRuntime(chat, {
    isSendDisabled: preparingAttachments || savingEstimate || dictating,
  })
  const stop = chat.stop
  const busy = chat.status === 'streaming' || chat.status === 'submitted'
  const latestMessage = chat.messages.at(-1)
  const proposalNotes = new Map(
    chat.messages.map((message) => [message.id, visibleProposalNotes(message)]),
  )
  const latestHasEstimateCard =
    latestMessage !== undefined && Boolean(proposalNotes.get(latestMessage.id)?.length)
  const searchFallbacks = emptySearchFallbacks(chat.messages, busy)
  const emptyInventory = emptyInventorySearches(chat.messages, busy)
  const currentTool =
    latestMessage?.role === 'assistant'
      ? latestMessage.parts.find((part) => 'state' in part && part.state === 'input-streaming')
      : undefined
  const searching = chat.messages
    .at(-1)
    ?.parts.some((part) => part.type === 'tool-buscar' && part.state !== 'output-available')
  const plan = chatPlan(chat.messages, {
    undoneClients,
    estimateState: (key) => {
      const review = estimateReviews?.byMessage(key)
      if (!review?.saved) return 'pending'
      return undoneDrafts.has(review.draftId) ? 'undone' : 'saved'
    },
  })
  const lastUser = [...chat.messages].reverse().find((message) => message.role === 'user')
  const pendingImages =
    lastUser?.parts.filter((part) => part.type === 'file' && part.mediaType === 'image/jpeg')
      .length ?? 0
  const pendingAudio = lastUser?.parts.some(
    (part) => part.type === 'file' && part.mediaType === 'audio/wav',
  )
  const hasStreamingText =
    latestMessage?.role === 'assistant' &&
    latestMessage.parts.some(
      (part) => part.type === 'text' && part.state === 'streaming' && part.text.length > 0,
    )
  const activity = searching
    ? 'Buscando en Menos Líos…'
    : currentTool?.type === 'tool-proponer_cliente'
      ? 'Preparando los datos del cliente…'
      : currentTool?.type === 'tool-proponer_materiales' ||
          currentTool?.type === 'tool-proponer_referencia_catalogo' ||
          currentTool?.type === 'tool-proponer_precios_catalogo'
        ? 'Preparando la propuesta del catálogo…'
        : currentTool?.type === 'tool-proponer_partidas' ||
            currentTool?.type === 'tool-proponer_presupuesto'
          ? 'Preparando las partidas…'
          : pendingAudio && !hasStreamingText
            ? 'Procesando el audio…'
            : pendingImages && !hasStreamingText
              ? pendingImages === 1
                ? 'Analizando la foto…'
                : `Analizando ${pendingImages} fotos…`
              : 'Preparando respuesta…'
  useEffect(() => {
    // A client saved from the review form or directly by the assistant resumes the request once.
    for (const completed of [completedClientProposal, autoSavedClient]) {
      if (!completed) continue
      completedProposals.current.add(completed.id)
      if (
        busy ||
        !access.data ||
        !can(session?.role, 'clients:write') ||
        continuedClients.current.has(completed.id)
      )
        continue
      const result = confirmClientProposal(chat.messages, completed)
      if (!result) continue
      continuedClients.current.add(completed.id)
      chat.setMessages(result.messages)
      if (result.shouldContinue) {
        continuingClient.current =
          [...chat.messages].reverse().find((message) => message.role === 'user')?.id ?? null
        chat.clearError()
        onOpenChange(true, false)
        void chat.sendMessage()
      }
      return
    }
  }, [
    completedClientProposal,
    autoSavedClient,
    busy,
    access.data,
    session?.role,
    chat.messages,
    chat.setMessages,
    chat.clearError,
    chat.sendMessage,
    onOpenChange,
  ])
  // A complete new-estimate proposal is saved as a draft (never sent) so the card can offer
  // open / review-send / undo instead of asking for a manual step.
  useEffect(() => {
    if (
      busy ||
      target ||
      !estimateReviews ||
      !access.data ||
      savingEstimateRef.current ||
      !can(session?.role, 'estimates:write')
    )
      return
    const message = chat.messages.at(-1)
    if (message?.role !== 'assistant') return
    for (const part of message.parts) {
      if (part.type !== 'tool-proponer_presupuesto' || part.state !== 'output-available') continue
      const key = `${message.id}:${part.toolCallId}`
      if (autoSavedProposals.current.has(key) || estimateReviews.byMessage(key)) continue
      const proposal = estimateDraftProposalSchema.safeParse(part.input)
      if (!proposal.success) continue
      autoSavedProposals.current.add(key)
      const review = estimateReviews.stage(key, part.toolCallId, proposal.data, 'chat')
      savingEstimateRef.current = true
      setSavingEstimate(true)
      void saveChatEstimate({
        tenantId,
        userId,
        session,
        draftId: review.draftId,
        proposal: proposal.data,
      })
        .then((result) => {
          if (result.saved) estimateReviews.markSaved(result.id)
        })
        .catch(() => {})
        .finally(() => {
          savingEstimateRef.current = false
          setSavingEstimate(false)
        })
      return
    }
  }, [chat.messages, busy, target, estimateReviews, access.data, session, tenantId, userId])
  useEffect(() => {
    persistChatHistory(historyScope, chat.messages)
  }, [chat.messages, historyScope])
  const completedEstimateToolIds = estimateReviews?.completedToolIds
  useEffect(() => {
    for (const id of completedEstimateToolIds ?? []) completedProposals.current.add(id)
  }, [completedEstimateToolIds])
  useEffect(
    () => () => {
      void stop()
    },
    [stop],
  )
  useEffect(() => {
    if (open) {
      titleRef.current?.focus()
      if (messagesRef.current && !stickToLatest.current)
        messagesRef.current.scrollTop = scrollPosition.current
    }
  }, [open])
  useEffect(() => {
    if (!open || !panelRef.current) return
    const dismissOptions = (event: PointerEvent) => {
      const options = optionsRef.current
      if (options?.open && event.target instanceof Node && !options.contains(event.target))
        options.open = false
    }
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (!panelRef.current?.contains(document.activeElement)) return
      event.preventDefault()
      const options = optionsRef.current
      if (options?.open) {
        options.open = false
        options.querySelector('summary')?.focus()
      } else onOpenChange(false)
    }
    document.addEventListener('pointerdown', dismissOptions)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('pointerdown', dismissOptions)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [onOpenChange, open])
  useEffect(() => {
    if (!mobile || !open) return
    const panel = panelRef.current
    const viewport = window.visualViewport
    if (!panel || !viewport) return
    const update = () => {
      panel.style.setProperty('--ai-chat-viewport-height', `${viewport.height}px`)
      panel.style.setProperty('--ai-chat-viewport-top', `${viewport.offsetTop}px`)
    }
    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
      panel.style.removeProperty('--ai-chat-viewport-height')
      panel.style.removeProperty('--ai-chat-viewport-top')
    }
  }, [mobile, open])
  useEffect(() => {
    if (latestMessage?.role === 'user' && lastSent.current !== latestMessage.id) {
      lastSent.current = latestMessage.id
      stickToLatest.current = true
    }
    const element = messagesRef.current
    if (element && stickToLatest.current) element.scrollTop = element.scrollHeight
  }, [chat.messages, latestMessage, open])
  useEffect(() => {
    if (!prompt) return
    runtime.thread.composer.setText(prompt)
    onPromptUsed()
  }, [prompt, runtime, onPromptUsed])
  // A valid, clearly new client is created directly. Doubtful data (invalid identifiers or a
  // possible duplicate) opens the review form instead.
  useEffect(() => {
    if (busy || !access.data || !can(session?.role, 'clients:write')) return
    const message = chat.messages.at(-1)
    if (message?.role !== 'assistant') return
    for (const part of message.parts) {
      if (part.type !== 'tool-proponer_cliente' || part.state !== 'output-available') continue
      const toolCallId = part.toolCallId
      if (
        autoSavedClients.current.has(toolCallId) ||
        completedProposals.current.has(toolCallId) ||
        clientSavedOutputSchema.safeParse(part.output).success
      )
        continue
      const proposal = clientProposalSchema.safeParse(part.input)
      if (!proposal.success) continue
      autoSavedClients.current.add(toolCallId)
      const review = () => onCreateClient(proposal.data, toolCallId)
      void queryClient
        .fetchQuery(clientTypesQuery(tenantId))
        .then(
          (types) => types[0]?.value,
          () => undefined,
        )
        .then((kind) =>
          saveChatClient({
            tenantId,
            userId,
            session,
            proposal: proposal.data,
            ...(kind ? { kind } : {}),
          }),
        )
        .then((result) => {
          if (result.saved) setAutoSavedClient({ id: toolCallId, clientId: result.id })
          else review()
        })
        .catch(review)
      return
    }
  }, [chat.messages, busy, access.data, session, tenantId, userId, queryClient, onCreateClient])

  const failure =
    !busy && chat.error
      ? chatFailure(chat.error, typeof navigator !== 'undefined' && navigator.onLine === false)
      : null
  const canRetry =
    failure?.retry &&
    !busy &&
    ((continuingClient.current !== null && continuingClient.current === lastUser?.id) ||
      latestMessage?.role === 'user' ||
      (latestMessage?.role === 'assistant' &&
        !latestMessage.parts.some((part) => part.type.startsWith('tool-'))))
  const failedText =
    failure && latestMessage?.role === 'user'
      ? latestMessage.parts
          .flatMap((part) => (part.type === 'text' ? [part.text] : []))
          .join('\n')
          .trim()
      : ''
  function dismissFailure(removeTurn = false) {
    if (latestMessage?.role === 'user') {
      dismissedFailedTurns.current.add(latestMessage.id)
      if (removeTurn)
        chat.setMessages((messages) =>
          messages.filter((message) => message.id !== latestMessage.id),
        )
    }
    chat.clearError()
  }
  function recoverText() {
    const composer = runtime.thread.composer
    if (!failedText || composer.getState().text) return
    dismissFailure(true)
    composer.setText(failedText)
    inputRef.current?.focus()
  }
  function jumpToLatest() {
    stickToLatest.current = true
    const element = messagesRef.current
    if (element) {
      element.scrollTop = element.scrollHeight
      element.focus({ preventScroll: true })
    }
    setShowLatest(false)
  }
  function newConversation() {
    chat.clearError()
    chat.setMessages([])
    clearChatHistory(historyScope)
    setApplied(new Set())
    autoSavedClients.current.clear()
    autoSavedProposals.current.clear()
    setAutoSavedClient(null)
    completedProposals.current.clear()
    continuedClients.current.clear()
    continuingClient.current = null
    addedEstimateCalls.current.clear()
    setAddedEstimateLines(new Map())
    transcripts.current.clear()
    dismissedFailedTurns.current.clear()
    setApplyError('')
    setEstimateCommand(null)
    stickToLatest.current = true
    setShowLatest(false)
    titleRef.current?.focus()
  }
  function close() {
    setDictating(false)
    onOpenChange(false)
  }

  function estimateClientName(clientId: string | null) {
    return data.clients.find(
      (item) => item.id === clientId && item.tenantId === tenantId && !item.archivedAt,
    )?.name
  }

  function openedEstimatePreview() {
    const estimate = target?.estimate
    if (!estimate || estimate.tenantId !== tenantId) return undefined
    const client = estimateClientName(estimate.clientId)
    return {
      title: estimate.title
        ? `Partidas para ${estimate.title}`
        : 'Partidas para el borrador abierto',
      ...(client ? { client } : {}),
    }
  }

  function undoSavedDraft(draftId: string) {
    const result = undoChatEstimate(draftId)
    if (result.undone) setUndoneDrafts((previous) => new Set(previous).add(draftId))
    else setEstimateCommand({ message: result.reason })
  }

  function reviewEstimateProposal(
    key: string,
    toolCallId: string,
    proposal: EstimateDraftProposal,
    fromLines = false,
  ) {
    const existing = estimateReviews?.byMessage(key)
    const allowed = estimateReviews && can(session?.role, 'estimates:write') && !savingEstimate
    const client = estimateClientName(proposal.clientId)
    const undone = existing ? undoneDrafts.has(existing.draftId) : false
    const persisted = existing?.saved
      ? latest.current.estimates.find(
          (item) => item.id === existing.draftId && item.tenantId === tenantId,
        )
      : undefined
    const draftActions =
      allowed &&
      existing?.saved &&
      persisted?.status === 'draft' &&
      !undone &&
      draftIsUntouched(persisted, proposal)
        ? {
            onUndo: () => undoSavedDraft(existing.draftId),
            ...(client &&
            latest.current.clients.find((item) => item.id === persisted.clientId)?.email
              ? {
                  onReviewSend: () => {
                    onOpenChange(false, false)
                    void navigate({
                      href: `/presupuestos/${encodeURIComponent(persisted.id)}?revisarEnvio=true`,
                    })
                  },
                }
              : {}),
          }
        : {}
    return {
      ...(fromLines ? {} : { title: proposal.title?.trim() || 'Presupuesto sin título' }),
      ...(client ? { client } : {}),
      ...(undone ? { undone: true } : {}),
      ...draftActions,
      ...(allowed && existing?.saved && !undone ? { savedId: existing.draftId } : {}),
      onOpen:
        allowed && (existing || !fromLines || proposal.suggestion.lines.length)
          ? () => {
              if (savingEstimateRef.current) return
              if (existing?.saved) return
              const review = estimateReviews.stage(key, toolCallId, proposal)
              onOpenChange(false, false)
              void navigate({
                to: '/presupuestos/nuevo',
                search: {
                  review: review.draftId,
                  clientId: '',
                  title: '',
                  format: 'table',
                  purpose: 'work',
                },
              })
            }
          : undefined,
    }
  }

  function submitEstimateCommand(event: SyntheticEvent) {
    if (dictating) {
      event.preventDefault()
      return
    }
    const composer = runtime.thread.composer
    const state = composer.getState()
    const command = typedEstimateCommand(state.text)
    if (!command) {
      setEstimateCommand(null)
      return
    }
    event.preventDefault()
    if (busy || preparingAttachments || savingEstimateRef.current) return
    if (state.attachments.length || state.quote) {
      setEstimateCommand({
        message: 'Envía la orden por separado, sin adjuntos ni citas.',
      })
      return
    }
    const submitText = state.text
    const estimate = latestEstimateProposal(chat.messages)
    if (!estimate || !estimateReviews) {
      setEstimateCommand({
        message:
          command === 'save'
            ? 'No se guardó nada. Revisa el presupuesto que quieres guardar.'
            : 'No se envió nada. Abre primero el presupuesto que quieres enviar.',
      })
      return
    }
    if (!can(session?.role, 'estimates:write')) {
      setEstimateCommand({
        message:
          command === 'save'
            ? 'No tienes permiso para guardar presupuestos.'
            : 'No tienes permiso para enviar presupuestos.',
      })
      return
    }

    const existing = estimateReviews.byMessage(estimate.key)
    if (command === 'review-email') {
      const persisted = existing?.saved
        ? latest.current.estimates.find(
            (item) => item.id === existing.draftId && item.tenantId === tenantId,
          )
        : undefined
      if (!persisted || (persisted.status !== 'draft' && persisted.status !== 'sent')) {
        setEstimateCommand({
          message: 'No se envió nada. Guarda primero el presupuesto y abre la revisión de envío.',
        })
        return
      }
      composer.setText('')
      // The estimate detail route owns recipient resolution and final external-send approval.
      void navigate({
        href: `/presupuestos/${encodeURIComponent(persisted.id)}?revisarEnvio=true`,
      })
      onOpenChange(false, false)
      return
    }
    if (existing?.saved) {
      composer.setText('')
      setEstimateCommand({ message: 'El borrador ya estaba guardado.', id: existing.draftId })
      return
    }
    if (target || existing?.source === 'editor') {
      setEstimateCommand({
        message: 'Guarda el borrador en el editor para conservar los cambios que hayas hecho.',
      })
      return
    }
    const review = estimateReviews.stage(
      estimate.key,
      estimate.toolCallId,
      estimate.proposal,
      'chat',
    )
    savingEstimateRef.current = true
    setSavingEstimate(true)
    setEstimateCommand(null)
    void saveChatEstimate({
      tenantId,
      userId,
      session,
      draftId: review.draftId,
      proposal: estimate.proposal,
    })
      .then((result) => {
        if (!result.saved) {
          setEstimateCommand({ message: result.reason })
          return
        }
        estimateReviews.markSaved(result.id)
        if (composer.getState().text === submitText) composer.setText('')
        setEstimateCommand({ message: 'Borrador guardado. No se ha enviado.', id: result.id })
      })
      .catch(() => {
        setEstimateCommand({
          message: 'No pude confirmar el guardado. Reintenta con «guardar borrador».',
        })
      })
      .finally(() => {
        savingEstimateRef.current = false
        setSavingEstimate(false)
      })
  }

  if (!access.data) return null
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {open ? (
        <aside
          ref={panelRef}
          role={mobile ? 'dialog' : undefined}
          aria-modal={mobile || undefined}
          aria-labelledby="menoslios-chat-title"
          className="ai-chat-surface bg-background text-foreground"
        >
          <header className="border-border flex shrink-0 items-center gap-1 border-b px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
            <h2
              id="menoslios-chat-title"
              ref={titleRef}
              tabIndex={-1}
              className="min-w-0 flex-1 truncate text-base font-semibold outline-none"
            >
              Lía
            </h2>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11 shrink-0"
              isDisabled={busy || savingEstimate || !chat.messages.length}
              onPress={newConversation}
            >
              <NotePencil aria-hidden="true" className="size-4" />
              <span className="max-sm:sr-only">Nueva conversación</span>
            </Button>
            <details ref={optionsRef} className="relative">
              <summary
                aria-label="Opciones de Lía"
                className="hover:bg-muted focus-visible:ring-ring grid size-11 cursor-pointer list-none place-items-center rounded-lg focus-visible:ring-2 focus-visible:outline-none [&::-webkit-details-marker]:hidden"
              >
                <DotsThree aria-hidden="true" weight="bold" className="size-5" />
              </summary>
              <div className="bg-popover text-popover-foreground border-border absolute top-full right-0 z-20 mt-1 w-64 max-w-[calc(100vw-5.5rem)] space-y-2 rounded-xl border p-3 shadow-lg">
                <ChatCredits credits={credits.data} error={credits.isError} />
              </div>
            </details>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Cerrar Lía"
              className="size-11"
              onPress={close}
            >
              <X aria-hidden="true" className="size-4" />
            </Button>
          </header>
          <section
            ref={messagesRef}
            tabIndex={-1}
            aria-label="Conversación"
            className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-5 sm:px-5"
            onScroll={(event) => {
              scrollPosition.current = event.currentTarget.scrollTop
              const nearEnd = isNearChatEnd(event.currentTarget)
              stickToLatest.current = nearEnd
              setShowLatest(!nearEnd)
            }}
          >
            {!chat.messages.length ? (
              <ChatWelcome
                onSuggest={(value) => runtime.thread.composer.setText(value)}
                clients={can(session?.role, 'clients:read')}
                estimates={can(session?.role, 'estimates:write')}
                inventory={procurement && can(session?.role, 'catalog:read')}
                workBilling={canReviewWorkBilling}
                focus={openScreen}
              />
            ) : null}
            {chat.messages.map((message) => (
              <div key={message.id} className="min-w-0 space-y-3 empty:hidden">
                {message.parts.map((part, index) => {
                  if (part.type === 'text') {
                    if (
                      part.state !== 'streaming' &&
                      repeatsEstimateProposal(part.text, proposalNotes.get(message.id) ?? [])
                    )
                      return null
                    return (
                      <ChatMessage
                        key={index}
                        text={part.text}
                        user={message.role === 'user'}
                        streaming={
                          busy && message.id === latestMessage?.id && part.state === 'streaming'
                        }
                      />
                    )
                  }
                  if (part.type === 'file' && message.role === 'user')
                    return part.mediaType === 'image/jpeg' ? (
                      <img
                        key={index}
                        src={part.url}
                        alt="Imagen adjunta"
                        className="ml-auto max-h-40 max-w-40 rounded-xl object-contain"
                      />
                    ) : part.mediaType === 'audio/wav' ? (
                      <div key={index} className="ml-auto w-fit max-w-full space-y-1">
                        {/* La grabación del usuario no dispone de transcripción. */}
                        {/* oxlint-disable-next-line jsx-a11y/media-has-caption */}
                        <audio
                          controls
                          src={part.url}
                          aria-label="Audio adjunto"
                          className="max-w-full"
                        />
                      </div>
                    ) : null
                  if (
                    part.type === 'tool-mostrar_trabajos_por_facturar' &&
                    (part.state === 'input-available' || part.state === 'output-available') &&
                    showWorkBillingSchema.safeParse(part.input).success
                  )
                    return canReviewWorkBilling ? (
                      <ChatWorkBillingCard
                        key={part.toolCallId}
                        tenantId={tenantId}
                        userId={userId}
                        onOpen={() => {
                          if (mobile) onOpenChange(false, false)
                        }}
                      />
                    ) : (
                      <p key={part.toolCallId} className="text-muted-foreground text-sm">
                        Solo la oficina autorizada puede revisar los trabajos por facturar.
                      </p>
                    )
                  if (part.type === 'tool-buscar' && part.state === 'output-available')
                    return (
                      <ChatSearchResults
                        key={part.toolCallId}
                        output={part.output}
                        showEmpty={searchFallbacks.has(part.toolCallId)}
                        showEmptyInventory={
                          procurement &&
                          can(session?.role, 'catalog:read') &&
                          emptyInventory.has(part.toolCallId)
                        }
                        canCreateCatalog={can(session?.role, 'catalog:write')}
                        clients={can(session?.role, 'clients:read') ? data.clients : []}
                        tenantId={tenantId}
                        onOpen={() => {
                          if (mobile) onOpenChange(false, false)
                        }}
                      />
                    )
                  if (
                    (part.type === 'tool-proponer_materiales' ||
                      part.type === 'tool-proponer_precios_catalogo') &&
                    part.state === 'input-streaming'
                  ) {
                    return null
                  }
                  if (
                    (part.type === 'tool-proponer_materiales' ||
                      part.type === 'tool-proponer_precios_catalogo') &&
                    (part.state === 'input-available' || part.state === 'output-available')
                  ) {
                    const creation =
                      part.type === 'tool-proponer_materiales'
                        ? catalogCreateProposalSchema.safeParse(part.input)
                        : null
                    const prices =
                      part.type === 'tool-proponer_precios_catalogo'
                        ? catalogPriceProposalSchema.safeParse(part.input)
                        : null
                    const proposal = creation?.success
                      ? { type: 'create' as const, value: creation.data }
                      : prices?.success
                        ? { type: 'prices' as const, value: prices.data }
                        : null
                    return proposal ? (
                      <CatalogBatchProposal
                        key={index}
                        proposal={proposal}
                        tenantId={tenantId}
                        enabled={!applied.has(part.toolCallId)}
                        onAttempt={() => {
                          completedProposals.current.add(part.toolCallId)
                          setApplied((previous) => new Set(previous).add(part.toolCallId))
                        }}
                      />
                    ) : null
                  }
                  if (
                    part.type === 'tool-proponer_referencia_catalogo' &&
                    (part.state === 'input-available' || part.state === 'output-available')
                  ) {
                    const parsed = catalogReferenceProposalSchema.safeParse(part.input)
                    return parsed.success ? (
                      <CatalogReferenceProposal
                        key={index}
                        proposal={parsed.data}
                        tenantId={tenantId}
                        enabled={!applied.has(part.toolCallId)}
                        onSaved={() => {
                          completedProposals.current.add(part.toolCallId)
                          setApplied((previous) => new Set(previous).add(part.toolCallId))
                        }}
                      />
                    ) : null
                  }
                  if (
                    (part.type === 'tool-proponer_edicion_cliente' ||
                      part.type === 'tool-proponer_stock') &&
                    (part.state === 'input-available' || part.state === 'output-available')
                  ) {
                    const clientEdit =
                      part.type === 'tool-proponer_edicion_cliente'
                        ? clientEditProposalSchema.safeParse(part.input)
                        : null
                    const stockEdit =
                      part.type === 'tool-proponer_stock'
                        ? inventoryProposalSchema.safeParse(part.input)
                        : null
                    const proposal = clientEdit?.success
                      ? { type: 'cliente' as const, value: clientEdit.data }
                      : stockEdit?.success
                        ? { type: 'stock' as const, value: stockEdit.data }
                        : null
                    return proposal ? (
                      <RecordProposal
                        key={index}
                        proposal={proposal}
                        tenantId={tenantId}
                        enabled={
                          !applied.has(part.toolCallId) &&
                          (proposal.type !== 'stock' || procurement)
                        }
                        onSaved={() => {
                          completedProposals.current.add(part.toolCallId)
                          setApplied((previous) => new Set(previous).add(part.toolCallId))
                        }}
                      />
                    ) : null
                  }
                  if (
                    part.type === 'tool-proponer_edicion_partida' &&
                    (part.state === 'input-available' || part.state === 'output-available')
                  ) {
                    const parsed = estimateLineEditSchema.safeParse(part.input)
                    if (!parsed.success) return null
                    const proposal = parsed.data
                    const line =
                      target?.estimate.id === proposal.estimateId
                        ? target.estimate.lines.find((item) => item.id === proposal.lineId)
                        : undefined
                    const patch = target ? applyEstimateLineEdit(target.estimate, proposal) : null
                    return (
                      <ChatProposal key={index} title="Editar partida">
                        {line ? (
                          <div className="bg-muted/40 space-y-2 rounded-xl p-3 text-xs leading-relaxed">
                            <p className="text-muted-foreground">
                              Actual: {line.description} · {line.quantity} {line.unit} ·{' '}
                              {formatEuros(line.unitPriceCents)} / unidad
                            </p>
                            <p className="font-medium">
                              Propuesta: {proposal.description ?? line.description} ·{' '}
                              {proposal.quantity ?? line.quantity} {proposal.unit ?? line.unit} ·{' '}
                              {formatEuros(proposal.unitPriceCents ?? line.unitPriceCents)} / unidad
                            </p>
                          </div>
                        ) : (
                          <p>Abre el presupuesto en borrador para revisar esta partida.</p>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          isDisabled={
                            !patch ||
                            !target ||
                            !can(session?.role, 'estimates:write') ||
                            applied.has(part.toolCallId)
                          }
                          onPress={() => {
                            if (
                              !patch ||
                              !target ||
                              !can(session?.role, 'estimates:write') ||
                              applied.has(part.toolCallId)
                            )
                              return
                            target.apply(patch)
                            completedProposals.current.add(part.toolCallId)
                            setApplied((previous) => new Set(previous).add(part.toolCallId))
                          }}
                        >
                          Aplicar al borrador
                        </Button>
                        {applied.has(part.toolCallId) ? (
                          <p>Partida actualizada en el borrador. Revisa el presupuesto.</p>
                        ) : null}
                      </ChatProposal>
                    )
                  }
                  if (
                    (part.type === 'tool-proponer_cliente' ||
                      part.type === 'tool-proponer_partidas' ||
                      part.type === 'tool-proponer_presupuesto') &&
                    part.state === 'input-streaming'
                  ) {
                    return null
                  }
                  if (
                    part.type === 'tool-proponer_cliente' &&
                    (part.state === 'input-available' || part.state === 'output-available')
                  ) {
                    const proposal = clientProposalSchema.safeParse(part.input)
                    const saved = clientSavedOutputSchema.safeParse(part.output)
                    if (proposal.success && saved.success) {
                      const { clientId } = saved.data
                      const clientUndone = undoneClients.has(clientId)
                      return (
                        <ChatProposal key={index} title={`Cliente creado: ${proposal.data.name}`}>
                          <p className="text-muted-foreground break-words">
                            {[proposal.data.email, proposal.data.phone, proposal.data.taxId]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                          {clientUndone ? (
                            <p className="text-muted-foreground">Cliente deshecho.</p>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                to="/clientes/$clientId"
                                params={{ clientId }}
                                className="bg-primary text-primary-foreground focus-visible:ring-ring inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none"
                                onClick={() => onOpenChange(false, false)}
                              >
                                Abrir
                              </Link>
                              {can(session?.role, 'estimates:write') ? (
                                <Link
                                  to="/presupuestos/nuevo"
                                  search={{
                                    clientId,
                                    title: '',
                                    format: 'table',
                                    purpose: 'work',
                                  }}
                                  className="border-input hover:bg-muted focus-visible:ring-ring inline-flex min-h-11 items-center rounded-lg border px-3 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none"
                                  onClick={() => onOpenChange(false, false)}
                                >
                                  Crear presupuesto
                                </Link>
                              ) : null}
                              <Button
                                type="button"
                                variant="ghost"
                                className="min-h-11"
                                onPress={() => {
                                  const result = undoChatClient(clientId)
                                  if (result.undone)
                                    setUndoneClients((previous) => new Set(previous).add(clientId))
                                  else setApplyError(result.reason)
                                }}
                              >
                                Deshacer
                              </Button>
                            </div>
                          )}
                        </ChatProposal>
                      )
                    }
                    return proposal.success ? (
                      <ChatProposal key={index} title={`Nuevo cliente: ${proposal.data.name}`}>
                        <p className="text-muted-foreground break-words">
                          {[
                            proposal.data.email,
                            proposal.data.phone,
                            proposal.data.taxId,
                            proposal.data.address,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                        <Button
                          type="button"
                          isDisabled={!can(session?.role, 'clients:write')}
                          onPress={() => {
                            onOpenChange(false, false)
                            onCreateClient(proposal.data, part.toolCallId)
                          }}
                        >
                          Revisar formulario
                        </Button>
                      </ChatProposal>
                    ) : null
                  }
                  if (
                    (part.type === 'tool-proponer_presupuesto' ||
                      part.type === 'tool-proponer_partidas') &&
                    part.state === 'output-error'
                  )
                    return <EstimateProposalProblem key={index} />

                  if (
                    part.type === 'tool-proponer_presupuesto' &&
                    (part.state === 'input-available' || part.state === 'output-available')
                  ) {
                    const parsed = estimateDraftProposalSchema.safeParse(part.input)
                    if (!parsed.success) return <EstimateProposalProblem key={index} />
                    return (
                      <EstimateSuggestionPreview
                        key={index}
                        suggestion={parsed.data.suggestion}
                        blockedReason={
                          can(session?.role, 'estimates:write')
                            ? undefined
                            : 'No tienes permiso para crear presupuestos.'
                        }
                        review={reviewEstimateProposal(
                          `${message.id}:${part.toolCallId}`,
                          part.toolCallId,
                          parsed.data,
                        )}
                      />
                    )
                  }
                  if (
                    part.type === 'tool-proponer_partidas' &&
                    (part.state === 'input-available' || part.state === 'output-available')
                  ) {
                    const parsed = estimateSuggestionSchema.safeParse(part.input)
                    if (!parsed.success) return <EstimateProposalProblem key={index} />
                    const suggestion = parsed.data
                    const key = `${message.id}:${part.toolCallId}`
                    const previousReview = estimateReviews?.byMessage(key)
                    const appliedHere = addedEstimateLines.get(key)

                    if (!can(session?.role, 'estimates:write')) {
                      return (
                        <EstimateSuggestionPreview
                          key={index}
                          suggestion={suggestion}
                          blockedReason="No tienes permiso para crear o editar presupuestos."
                        />
                      )
                    }

                    if (appliedHere) {
                      return (
                        <EstimateSuggestionPreview
                          key={index}
                          suggestion={suggestion}
                          {...(target?.estimate.id === appliedHere.draftId
                            ? {
                                review: openedEstimatePreview(),
                                applied: {
                                  isNew: appliedHere.isNew,
                                  onReview: () => onOpenChange(false),
                                },
                              }
                            : {
                                blockedReason:
                                  'Estas partidas ya se añadieron al borrador que tenías abierto.',
                              })}
                        />
                      )
                    }

                    if (
                      previousReview ||
                      !target ||
                      target.estimate.status !== 'draft' ||
                      target.estimate.tenantId !== tenantId
                    ) {
                      const review = reviewEstimateProposal(
                        key,
                        part.toolCallId,
                        {
                          clientId: null,
                          title:
                            suggestion.lines.length === 1
                              ? (suggestion.lines[0]?.description ?? null)
                              : null,
                          suggestion,
                        },
                        true,
                      )
                      return (
                        <EstimateSuggestionPreview
                          key={index}
                          suggestion={suggestion}
                          review={review}
                        />
                      )
                    }

                    return (
                      <EstimateSuggestionPreview
                        key={index}
                        suggestion={suggestion}
                        review={openedEstimatePreview()}
                        onApply={() => {
                          const current = targetRef.current
                          if (
                            current?.estimate.id !== target.estimate.id ||
                            current.estimate.status !== 'draft' ||
                            current.estimate.tenantId !== tenantId ||
                            addedEstimateCalls.current.has(key)
                          )
                            return
                          const { patch, incomplete } = appendEstimateSuggestion(
                            current.estimate,
                            suggestion,
                            newId,
                          )
                          if (!patch.lines) {
                            setApplyError(
                              'No se pueden añadir las partidas. Revisa los bloques y límites del presupuesto.',
                            )
                            return
                          }
                          addedEstimateCalls.current.add(key)
                          current.apply(patch)
                          setAddedEstimateLines((previous) =>
                            new Map(previous).set(key, {
                              draftId: current.estimate.id,
                              isNew: current.isNew,
                            }),
                          )
                          if (!incomplete) completedProposals.current.add(part.toolCallId)
                          setApplyError('')
                        }}
                      />
                    )
                  }
                  return null
                })}
              </div>
            ))}
            <ChatPlan steps={plan} />
            {busy && (searching || currentTool || (!hasStreamingText && !latestHasEstimateCard)) ? (
              <ChatActivity>{activity}</ChatActivity>
            ) : null}
            {failure ? (
              <div className="border-destructive/25 bg-destructive/5 flex items-start gap-2 rounded-xl border p-3">
                <div className="min-w-0 flex-1">
                  <p role="alert" className="text-destructive text-sm">
                    {failure.message}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {canRetry ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onPress={() =>
                          void (continuingClient.current !== null &&
                          continuingClient.current === lastUser?.id
                            ? chat.sendMessage()
                            : chat.regenerate())
                        }
                      >
                        Reintentar
                      </Button>
                    ) : null}
                    {failedText ? (
                      <Button type="button" variant="ghost" size="sm" onPress={recoverText}>
                        Recuperar texto
                      </Button>
                    ) : null}
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Cerrar aviso de error"
                  onPress={() => dismissFailure()}
                >
                  <X aria-hidden="true" className="size-4" />
                </Button>
              </div>
            ) : null}
            {applyError ? (
              <p role="alert" className="text-destructive text-sm">
                {applyError}
              </p>
            ) : null}
          </section>
          <div className="border-border relative shrink-0 border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {showLatest ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="bg-background absolute right-4 bottom-full mb-2 shadow-sm"
                onPress={jumpToLatest}
              >
                <ArrowDown aria-hidden="true" /> Ir al final
              </Button>
            ) : null}
            {savingEstimate ? <ChatActivity>Guardando el borrador…</ChatActivity> : null}
            {estimateCommand ? (
              <output className="block text-sm">
                {estimateCommand.message}
                {estimateCommand.id ? (
                  <Link
                    to="/presupuestos/$estimateId"
                    params={{ estimateId: estimateCommand.id }}
                    className="text-primary ml-2 inline-flex min-h-11 items-center font-medium underline"
                    onClick={() => onOpenChange(false, false)}
                  >
                    Abrir presupuesto
                  </Link>
                ) : null}
              </output>
            ) : null}
            <ComposerPrimitive.Root
              onSubmit={submitEstimateCommand}
              className="border-input bg-background focus-within:ring-ring/30 rounded-2xl border p-2 shadow-sm focus-within:ring-2"
            >
              {!dictating ? (
                <ComposerPrimitive.Input
                  ref={inputRef}
                  onChange={() => {
                    if (chat.error) dismissFailure(true)
                  }}
                  aria-label="Mensaje al asistente"
                  placeholder="Escribe un mensaje…"
                  maxLength={4000}
                  addAttachmentOnPaste={false}
                  className="placeholder:text-muted-foreground max-h-32 min-h-12 w-full resize-none bg-transparent px-2 py-1.5 text-base outline-none"
                />
              ) : null}
              <ChatAttachments
                tenantId={tenantId}
                busy={busy}
                onCloudRequest={() => {
                  void queryClient.invalidateQueries({ queryKey: ['ai-credits', tenantId, userId] })
                }}
                onProcessingChange={setPreparingAttachments}
                onDictationChange={(active) => {
                  setDictating(active)
                  if (!active && !mobile) {
                    requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }))
                  }
                }}
                onTranscript={(text) => {
                  if (chat.error) dismissFailure(true)
                  const composer = runtime.thread.composer
                  composer.setText(mergeDictation(composer.getState().text, text, 4000))
                }}
                action={
                  busy ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="min-h-11 min-w-11"
                      aria-label="Detener respuesta"
                      onPress={() => void chat.stop()}
                    >
                      <Stop aria-hidden="true" weight="fill" />
                    </Button>
                  ) : (
                    <ComposerPrimitive.Send
                      aria-label="Enviar mensaje"
                      onClick={submitEstimateCommand}
                      className="bg-primary text-primary-foreground focus-visible:ring-ring flex size-11 items-center justify-center rounded-xl focus-visible:ring-2 focus-visible:outline-none disabled:opacity-40"
                    >
                      <ArrowUp aria-hidden="true" className="size-4" />
                    </ComposerPrimitive.Send>
                  )
                }
              />
            </ComposerPrimitive.Root>
          </div>
        </aside>
      ) : null}
    </AssistantRuntimeProvider>
  )
}

function EstimateProposalProblem() {
  return (
    <p
      role="alert"
      className="border-destructive/25 bg-destructive/5 text-destructive rounded-xl border px-3 py-2.5 text-sm"
    >
      No se pudo preparar una propuesta válida. Revisa los datos o vuelve a pedírmela.
    </p>
  )
}
