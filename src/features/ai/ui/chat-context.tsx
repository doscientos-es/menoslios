import { Button } from '@doscientos/ui'
import { Sparkle } from '@phosphor-icons/react'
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
const AiChatPanel = lazy(() =>
  import('./chat-panel').then((module) => ({ default: module.AiChatPanel })),
)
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
}: AiChatProviderProps) {
  const access = useAiAccess(tenantId, userId)
  const [open, setOpen] = useState(false)
  const [requested, setRequested] = useState(false)
  const [prompt, setPrompt] = useState('')
  const [estimate, setEstimate] = useState<DraftTarget | null>(null)
  const [mobile, setMobile] = useState(false)
  const trigger = useRef<HTMLElement | null>(null)
  const fallbackLauncher = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const query = window.matchMedia('(width < 48rem)')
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

  function showAssistant(value = '') {
    if (!access.data) return
    if (!open && document.activeElement instanceof HTMLElement)
      trigger.current = document.activeElement
    setPrompt(value)
    setRequested(true)
    setOpen(true)
  }

  return (
    <ChatContext.Provider value={{ open: showAssistant, setEstimate, estimate }}>
      <div className="contents" inert={mobile && open && Boolean(access.data)}>
        {children}
      </div>
      {access.data && !open ? (
        <Button
          ref={fallbackLauncher}
          type="button"
          className={launcherPosition}
          onPress={() => showAssistant()}
        >
          <Sparkle aria-hidden="true" className="size-4" /> Asistente
        </Button>
      ) : null}
      {access.data && requested ? (
        <CatchBoundary
          getResetKey={() => open}
          errorComponent={() =>
            open ? (
              <div
                className={`bg-background text-foreground border-border max-w-[calc(100vw-2rem)] space-y-2 rounded-lg border p-3 ${launcherPosition}`}
              >
                <p role="alert">
                  No se pudo abrir el asistente. Recarga la página para reintentarlo.
                </p>
                <Button size="sm" variant="outline" onPress={() => setAssistantOpen(false)}>
                  Cerrar aviso
                </Button>
              </div>
            ) : null
          }
        >
          <Suspense
            fallback={
              open ? (
                <div
                  className={`bg-background text-foreground border-border flex items-center gap-3 rounded-lg border px-4 py-2 text-sm ${launcherPosition}`}
                >
                  <output>Abriendo el asistente…</output>
                  <Button size="sm" variant="ghost" onPress={() => setAssistantOpen(false)}>
                    Cerrar
                  </Button>
                </div>
              ) : null
            }
          >
            <AiChatPanel
              open={open}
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
    </ChatContext.Provider>
  )
}
