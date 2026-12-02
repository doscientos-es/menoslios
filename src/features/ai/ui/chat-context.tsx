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
import { AppAssetLoadError, isAppAssetLoadFailure } from '@/shared/lib/app-error-feedback'
import { browserBuildVersion, tryBrowserPageUpdate } from '@/shared/lib/browser-page-update'
import { browserOnline, useBrowserOnline } from '@/shared/lib/use-browser-online'
import { getSaveStatus } from '@/shared/store/store'

import { useAiAccess } from '../application/ai-access'
import type { ClientProposal, ClientProposalProgress } from '../domain/chat-tools'
import { consumeChatOpen, rememberChatOpen } from './chat-open-recovery'
import { createChatPanelLoader } from './chat-panel-loader'
import { EstimateReviewsProvider } from './estimate-reviews-context'

import './chat-surface.css'

class ChatPanelAssetLoadError extends AppAssetLoadError {}

const loadAiChatPanel = createChatPanelLoader(() =>
  import('./chat-panel')
    .then((module) => ({ default: module.AiChatPanel }))
    .catch((cause: unknown) => {
      throw isAppAssetLoadFailure(cause) ? new ChatPanelAssetLoadError(cause) : cause
    }),
)

function newPanelAttempt(number: number) {
  // React.lazy also caches rejections; a retry needs a fresh lazy component.
  return { Panel: lazy(loadAiChatPanel), number }
}
const narrowChatQuery = '(width < 64rem)'

function warmAssistant() {
  // Skip fetching the engine until the user shows interest. Suspense handles opening/failures.
  if (browserOnline()) void loadAiChatPanel().catch(() => {})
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
  completedClientProposal: { id: string; clientId: string } | null
  blockingDialogOpen?: boolean
}

export function AiChatProvider(props: AiChatProviderProps) {
  const scope = `${props.tenantId}:${props.userId}`
  return (
    <EstimateReviewsProvider key={scope} {...(props.tenantId && props.userId ? { scope } : {})}>
      <ScopedAiChatProvider key={scope} {...props} />
    </EstimateReviewsProvider>
  )
}

function ScopedAiChatProvider({
  children,
  tenantId,
  userId,
  onCreateClient,
  onClientProgress,
  completedClientProposal,
  blockingDialogOpen = false,
}: AiChatProviderProps) {
  const access = useAiAccess(tenantId, userId)
  const scope = `${tenantId}:${userId}`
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
    if (!access.data || blockingDialogOpen) return
    const frame = window.requestAnimationFrame(() => {
      try {
        if (consumeChatOpen(sessionStorage, scope, window.location.pathname)) {
          setRequested(true)
          setAssistantOpen(true)
        }
      } catch {
        // Storage is optional; the launcher still works after a manual refresh.
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [access.data, blockingDialogOpen, scope, setAssistantOpen])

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
                  failure={{
                    error,
                    retry: retryPanel,
                    scope,
                    canRecoverAutomatically: !blockingDialogOpen && !prompt && !estimate,
                  }}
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
                completedClientProposal={completedClientProposal}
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
  failure?: {
    error: unknown
    retry: () => void
    scope: string
    canRecoverAutomatically: boolean
  }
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
  scope,
  canRecoverAutomatically,
}: {
  error: unknown
  retry: () => void
  scope: string
  canRecoverAutomatically: boolean
}) {
  const online = useBrowserOnline()
  const assetFailure = isAppAssetLoadFailure(error)
  const build = browserBuildVersion()
  const [checked, setChecked] = useState(false)
  const [saveWarning, setSaveWarning] = useState(false)
  const canCheck =
    online &&
    error instanceof ChatPanelAssetLoadError &&
    Boolean(build) &&
    canRecoverAutomatically &&
    onReadOnlyDashboard()
  const checking = canCheck && !checked

  function reloadAndReopen() {
    try {
      rememberChatOpen(sessionStorage, scope, window.location.pathname)
    } catch {
      // Reload still works if browser storage is blocked.
    }
    window.location.reload()
  }

  useEffect(() => {
    if (!checking) return
    const controller = new AbortController()
    let navigationTimeout: number | undefined
    const finish = () => {
      if (!controller.signal.aborted) setChecked(true)
    }
    void tryBrowserPageUpdate(
      build,
      controller.signal,
      () => browserOnline() && getSaveStatus().state === 'saved' && onReadOnlyDashboard(),
      () => {
        rememberChatOpen(sessionStorage, scope, window.location.pathname)
        window.location.reload()
      },
    ).then((started) => {
      if (controller.signal.aborted) return
      if (started) navigationTimeout = window.setTimeout(finish, 2500)
      else finish()
    })
    return () => {
      controller.abort()
      window.clearTimeout(navigationTimeout)
    }
  }, [build, checking, scope])

  if (checking) {
    return (
      <div className="p-4">
        <output className="text-muted-foreground text-sm">
          Comprobando si Lía necesita actualizarse…
        </output>
      </div>
    )
  }

  return (
    <div className="space-y-3 p-4">
      <div role="alert" className="space-y-1 text-sm">
        <p className="font-medium">{online ? 'No se pudo abrir Lía' : 'Sin conexión'}</p>
        <p className="text-muted-foreground">
          {!online
            ? 'Vuelve a conectarte para abrir Lía.'
            : assetFailure
              ? 'No se pudo descargar el panel. Si tienes cambios en esta página, guárdalos antes de recargar.'
              : 'Puedes volver a abrir el panel sin salir de esta página.'}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {assetFailure ? (
          <Button
            type="button"
            isDisabled={!online}
            onPress={() => {
              if (getSaveStatus().state === 'saved') reloadAndReopen()
              else setSaveWarning(true)
            }}
          >
            Recargar y abrir Lía
          </Button>
        ) : (
          <Button type="button" onPress={retry} isDisabled={!online}>
            Reintentar
          </Button>
        )}
      </div>
      {saveWarning ? (
        <output className="text-muted-foreground block text-sm">
          Guarda los cambios de esta página antes de recargar.
        </output>
      ) : null}
    </div>
  )
}

// Only the read-only dashboard can update itself. Forms and editors may keep
// local input outside of the shared save queue.
function onReadOnlyDashboard() {
  return (
    typeof document !== 'undefined' &&
    window.location.pathname === '/' &&
    !document.querySelector(
      '[data-dashboard-editing], dialog[open], [role="dialog"]:not(.ai-chat-surface)',
    )
  )
}
