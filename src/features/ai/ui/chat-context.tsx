import { Button } from '@doscientos/ui'
import { Sparkle, X } from '@phosphor-icons/react'
import { CatchBoundary, type ErrorComponentProps } from '@tanstack/react-router'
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
import { isAppAssetLoadFailure } from '@/shared/lib/app-error-feedback'
import { useBrowserOnline } from '@/shared/lib/use-browser-online'
import { getSaveStatus } from '@/shared/store/store'

import { useAiAccess } from '../application/ai-access'
import type { ClientProposal, ClientProposalProgress } from '../domain/chat-tools'
import { createChatPanelLoader } from './chat-panel-loader'
import { EstimateReviewsProvider } from './estimate-reviews-context'

import './chat-surface.css'

const loadAiChatPanel = createChatPanelLoader(() =>
  import('./chat-panel').then((module) => ({ default: module.AiChatPanel })),
)

function newPanelAttempt(number: number) {
  // React.lazy also caches rejections; a retry needs a fresh lazy component.
  return { Panel: lazy(loadAiChatPanel), number }
}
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
  const scope = `${props.tenantId}:${props.userId}`
  return (
    <EstimateReviewsProvider key={scope} scope={props.tenantId && props.userId ? scope : undefined}>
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
  const [{ Panel, number: attempt }, setAttempt] = useState(() => newPanelAttempt(0))
  const [prompt, setPrompt] = useState('')
  const [estimate, setEstimate] = useState<DraftTarget | null>(null)
  const [mobile, setMobile] = useState(false)
  const retryOnOpen = useRef(false)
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

  const retryPanel = useCallback(() => {
    setAttempt((previous) => newPanelAttempt(previous.number + 1))
  }, [])

  function showAssistant(value = '') {
    if (!access.data || (mobile && blockingDialogOpen)) return
    if (!open && document.activeElement instanceof HTMLElement)
      trigger.current = document.activeElement
    if (retryOnOpen.current) {
      retryOnOpen.current = false
      retryPanel()
    }
    if (value) setPrompt(value)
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
            <Sparkle aria-hidden="true" className="size-4" /> Lía
          </Button>
        ) : null}
        {access.data && requested ? (
          <CatchBoundary
            key={attempt}
            getResetKey={() => shown}
            errorComponent={({ error }: ErrorComponentProps) =>
              shown ? (
                <AiChatPlaceholder
                  mobile={mobile}
                  failure={{ error, retry: retryPanel, retried: attempt > 0 }}
                  onClose={() => {
                    retryOnOpen.current = true
                    setAssistantOpen(false)
                  }}
                />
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
              <Panel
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
  failure,
  onClose,
}: {
  mobile: boolean
  failure?: { error: unknown; retry: () => void; retried: boolean }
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
          Lía
        </h2>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11"
          aria-label="Cerrar Lía"
          onPress={onClose}
        >
          <X aria-hidden="true" className="size-4" />
        </Button>
      </header>
      {failure ? (
        <AiChatOpenError {...failure} />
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

function AiChatOpenError({
  error,
  retry,
  retried,
}: {
  error: unknown
  retry: () => void
  retried: boolean
}) {
  const online = useBrowserOnline()
  const assetFailure = isAppAssetLoadFailure(error)
  const [saveWarning, setSaveWarning] = useState(false)

  return (
    <div className="space-y-3 p-4">
      <div role="alert" className="space-y-1 text-sm">
        <p className="font-medium">{online ? 'No se pudo abrir Lía' : 'Sin conexión'}</p>
        <p className="text-muted-foreground">
          {!online
            ? 'Vuelve a conectarte para abrir Lía.'
            : assetFailure && retried
              ? 'Si sigue sin cargar, puedes volver a descargar la app.'
              : assetFailure
                ? 'No se pudo cargar el panel. Puedes reintentarlo aquí.'
                : 'Puedes volver a abrir el panel sin salir de esta página.'}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onPress={retry} isDisabled={!online}>
          Reintentar
        </Button>
        {online && assetFailure && retried ? (
          <Button
            type="button"
            variant="outline"
            onPress={() => {
              if (getSaveStatus().state === 'saved') window.location.reload()
              else setSaveWarning(true)
            }}
          >
            Recargar la app
          </Button>
        ) : null}
      </div>
      {saveWarning ? (
        <p role="status" className="text-muted-foreground text-sm">
          Guarda los cambios de esta página antes de recargar.
        </p>
      ) : null}
    </div>
  )
}
