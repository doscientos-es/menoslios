import { Button } from '@doscientos/ui'
import { Sparkle, X } from '@phosphor-icons/react'
import { CatchBoundary } from '@tanstack/react-router'
import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import type { Estimate } from '@/shared/domain/types'

import { useAiAccess } from '../application/ai-access'
import type { ClientProposal, ClientProposalProgress } from '../domain/chat-tools'
import { EstimateReviewsProvider } from './estimate-reviews-context'

import './chat-surface.css'

const loadAiChatPanel = () =>
  import('./chat-panel').then((module) => ({ default: module.AiChatPanel }))

const AiChatPanel = lazy(loadAiChatPanel)
const narrowChatQuery = '(width < 64rem)'

function warmAssistant() {
  // Skip fetching the engine until the user shows interest. Suspense handles opening/failures.
  void loadAiChatPanel().catch(() => {})
}

const launcherPosition = 'fixed right-4 bottom-20 z-40 shadow-lg md:bottom-6'

export type DraftTarget = {
  estimate: Estimate
  apply: (patch: Partial<Estimate>) => void
  isNew: boolean
}
export type ClientProgress = {
  id: string
  values: ClientProposalProgress
  streaming: boolean
  stop: () => void
}
type ChatContextValue = {
  open: (prompt?: string) => void
  setEstimate: (target: DraftTarget | null) => void
  estimate: DraftTarget | null
}

const ChatContext = createContext<ChatContextValue | null>(null)

export function useAiChat() {
  return useContext(ChatContext)
}

type AiChatProviderProps = {
  children: ReactNode
  tenantId: string
  userId: string
  onCreateClient: (proposal: ClientProposal, proposalId: string) => void
  onClientProgress: (progress: ClientProgress) => void
  completedClientProposalId: string | null
  blockingDialogOpen?: boolean
}

export function AiChatProvider(props: AiChatProviderProps) {
  return (
    <EstimateReviewsProvider key={`${props.tenantId}:${props.userId}`}>
      <ScopedAiChatProvider {...props} />
    </EstimateReviewsProvider>
  )
}

function ScopedAiChatProvider({
  children,
  tenantId,
  userId,
  onCreateClient,
  onClientProgress,
  completedClientProposalId,
  blockingDialogOpen = false,
}: AiChatProviderProps) {
  const access = useAiAccess(tenantId, userId)
  const [open, setOpen] = useState(false)
  const [requested, setRequested] = useState(false)
  const [prompt, setPrompt] = useState('')
  const [estimate, setEstimate] = useState<DraftTarget | null>(null)
  const [mobile, setMobile] = useState(false)
  const trigger = useRef<HTMLElement | null>(null)
  const fallbackLauncher = useRef<HTMLButtonElement>(null)
  const layout = useRef<HTMLDivElement>(null)
  const shown = open && Boolean(access.data) && !(mobile && blockingDialogOpen)

  useEffect(() => {
    const query = window.matchMedia(narrowChatQuery)
    const update = () => setMobile(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  const setAssistantOpen = useCallback((next: boolean, restoreFocus = true) => {
    setOpen(next)
    if (!next && restoreFocus)
      window.requestAnimationFrame(() => {
        const previous = trigger.current
        if (previous?.isConnected && previous !== document.body) previous.focus()
        else fallbackLauncher.current?.focus()
      })
  }, [])

  useEffect(() => {
    // The mobile dialog and an application dialog must not trap focus at the same time.
    if (!open || !mobile || !blockingDialogOpen) return
    const frame = window.requestAnimationFrame(() => setAssistantOpen(false, false))
    return () => window.cancelAnimationFrame(frame)
  }, [blockingDialogOpen, mobile, open, setAssistantOpen])

  useEffect(() => {
    if (!mobile || !shown) return
    const frame = layout.current?.querySelector('.ai-chat-surface')
    if (frame && !frame.contains(document.activeElement))
      frame.querySelector<HTMLElement>('h2')?.focus()
  }, [mobile, shown])

  function showAssistant(value = '') {
    if (!access.data || (mobile && blockingDialogOpen)) return
    if (!open && document.activeElement instanceof HTMLElement)
      trigger.current = document.activeElement
    setPrompt(value)
    setRequested(true)
    setOpen(true)
  }

  return (
    <ChatContext.Provider value={{ open: showAssistant, setEstimate, estimate }}>
      <div ref={layout} className="ai-chat-layout" data-dock-open={shown ? '' : undefined}>
        <div className="ai-chat-workspace" inert={mobile && shown}>
          {children}
        </div>
        {access.data && !open && !(mobile && blockingDialogOpen) ? (
          <Button
            ref={fallbackLauncher}
            type="button"
            className={launcherPosition}
            onFocus={warmAssistant}
            onHoverStart={warmAssistant}
            onPress={() => showAssistant()}
          >
            <Sparkle aria-hidden="true" className="size-4" /> Asistente
          </Button>
        ) : null}
        {access.data && requested ? (
          <CatchBoundary
            getResetKey={() => shown}
            errorComponent={() =>
              shown ? (
                <AiChatPlaceholder mobile={mobile} error onClose={() => setAssistantOpen(false)} />
              ) : null
            }
          >
            <Suspense
              fallback={
                shown ? (
                  <AiChatPlaceholder mobile={mobile} onClose={() => setAssistantOpen(false)} />
                ) : null
              }
            >
              <AiChatPanel
                open={shown}
                onOpenChange={setAssistantOpen}
                mobile={mobile}
                prompt={prompt}
                onPromptUsed={() => setPrompt('')}
                tenantId={tenantId}
                userId={userId}
                onCreateClient={onCreateClient}
                onClientProgress={onClientProgress}
                completedClientProposalId={completedClientProposalId}
                target={estimate}
              />
            </Suspense>
          </CatchBoundary>
        ) : null}
      </div>
    </ChatContext.Provider>
  )
}

function AiChatPlaceholder({
  mobile,
  error = false,
  onClose,
}: {
  mobile: boolean
  error?: boolean
  onClose: () => void
}) {
  const frame = useRef<HTMLElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => title.current?.focus(), [])
  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        !frame.current?.contains(document.activeElement)
      )
        return
      event.preventDefault()
      onClose()
    }
    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [onClose])
  return (
    <aside
      ref={frame}
      className="ai-chat-surface bg-background text-foreground"
      role={mobile ? 'dialog' : undefined}
      aria-modal={mobile || undefined}
      aria-labelledby="menoslios-chat-title"
    >
      <header className="border-border flex shrink-0 items-center gap-1 border-b px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <h2
          ref={title}
          id="menoslios-chat-title"
          tabIndex={-1}
          className="min-w-0 flex-1 truncate text-base font-semibold outline-none"
        >
          Asistente de Menos Líos
        </h2>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11"
          aria-label="Cerrar asistente"
          onPress={onClose}
        >
          <X aria-hidden="true" className="size-4" />
        </Button>
      </header>
      {error ? (
        <p role="alert" className="text-muted-foreground p-4 text-sm">
          No se pudo abrir la conversación. Recarga la página para volver a intentarlo.
        </p>
      ) : (
        <>
          <div className="min-h-0 flex-1 space-y-3 p-4">
            <output className="text-muted-foreground block text-sm">Cargando conversación…</output>
            <span aria-hidden="true" className="bg-muted block h-3 w-4/5 rounded-md" />
            <span aria-hidden="true" className="bg-muted block h-3 w-3/5 rounded-md" />
          </div>
          <div aria-hidden="true" className="border-border shrink-0 border-t p-4">
            <div className="bg-muted/60 h-12 rounded-xl" />
          </div>
        </>
      )}
    </aside>
  )
}
