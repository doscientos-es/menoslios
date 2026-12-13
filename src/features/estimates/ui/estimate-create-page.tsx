import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
} from '@doscientos/ui'
import { useBlocker, useNavigate } from '@tanstack/react-router'
import { useRef, useState, type FormEvent } from 'react'

import { appendEstimateSuggestion, type EstimateDraftProposal } from '@/features/ai'
import { useSession } from '@/features/auth'
import type { EstimateFormat } from '@/shared/domain/estimate-document'
import type { Estimate } from '@/shared/domain/types'
import { newId, synchronizeStoreSaves, useSaveStatus, useTenantData } from '@/shared/store/store'

import { submitEstimateDraft } from '../application/estimate-actions'
import {
  clearDraftRecovery,
  draftHasContent,
  draftRecoveryKey,
  readDraftRecovery,
  writeDraftRecovery,
} from '../domain/estimate-draft-recovery'
import { seedEstimateProposal } from '../domain/estimate-from-proposal'

function localStorageOrUndefined(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
}
import {
  estimateSectionForField,
  resolveEstimateSection,
  type EstimateSectionId,
} from '../domain/estimate-navigation'
import {
  buildEstimateDraft,
  newEstimateIssues,
  type EstimatePurpose,
  type NewEstimateField,
} from '../domain/new-estimate'
import { EstimateDraftProvider } from './estimate-draft-context'
import { EstimateEditorPage } from './estimate-editor-page'
import { EstimateProposalReview } from './estimate-proposal-review'

/** Scrolls to the block of the field with a problem and focuses its first control. */
function focusEstimateField(form: HTMLFormElement, field: string) {
  requestAnimationFrame(() => {
    const block = form.querySelector<HTMLElement>(`[data-estimate-field="${field}"]`)
    if (!block) return
    const control = block.matches('input, textarea, button')
      ? block
      : block.querySelector<HTMLElement>('input:not([type="hidden"]), textarea, button')
    // Blocks may use `display: contents`, which has no box to scroll to: prefer the control.
    ;(control ?? block).scrollIntoView({ block: 'center', behavior: 'smooth' })
    control?.focus({ preventScroll: true })
  })
}

export function EstimateCreatePage({
  clientId = '',
  title = '',
  format = 'sections',
  purpose = 'contract',
  proposal,
  proposalDraftId,
  onProposalSaved,
  section,
}: {
  clientId?: string
  title?: string
  format?: EstimateFormat
  purpose?: EstimatePurpose
  proposal?: EstimateDraftProposal
  proposalDraftId?: string
  onProposalSaved?: (draftId: string) => void
  section?: EstimateSectionId
}) {
  const { tenant, clients } = useTenantData()
  const navigate = useNavigate({ from: '/presupuestos/nuevo' })
  const [initial] = useState(() => {
    const base = buildEstimateDraft(tenant, clientId, title, format, newId, new Date(), purpose)
    return proposal
      ? seedEstimateProposal({ ...base, id: proposalDraftId ?? base.id }, proposal, clients, newId)
      : { draft: base, pendingLines: [] }
  })
  const [draft, setDraft] = useState(initial.draft)
  const draftRef = useRef(draft)
  const submitted = useRef(false)
  const saved = useRef(false)
  const [pending, setPending] = useState(false)
  const [synchronizing, setSynchronizing] = useState(false)
  const submitting = useRef(false)
  const [error, setError] = useState<string | null>(null)
  // After a failed attempt every problem stays marked under its field and updates as it is fixed.
  const [attempted, setAttempted] = useState(false)
  const issues = attempted ? newEstimateIssues(draft) : {}
  const [pendingLines, setPendingLines] = useState(() =>
    initial.pendingLines.map((line, id) => ({ id, line })),
  )
  const handledLines = useRef(new Set<number>())
  const status = useSaveStatus()
  const busy = synchronizing || (pending && status.state !== 'error')

  const session = useSession()
  const recoveryKey = session?.userId ? draftRecoveryKey(tenant.id, session.userId) : ''
  // A proposal from the assistant already has its own source of truth.
  const [recovered, setRecovered] = useState(() =>
    recoveryKey && !proposal
      ? readDraftRecovery(localStorageOrUndefined(), recoveryKey, tenant.id)
      : null,
  )

  const blocker = useBlocker({
    // Switching tabs keeps the draft on screen; only leaving the page discards it.
    // No details means the caller did not say where it goes: treat it as leaving.
    shouldBlockFn: (details?: { current: { pathname: string }; next: { pathname: string } }) =>
      !saved.current && (!details || details.current.pathname !== details.next.pathname),
    enableBeforeUnload: () => !saved.current,
    withResolver: true,
  })

  function patch(id: string, changes: Partial<Estimate>) {
    if (submitted.current || id !== draftRef.current.id) return
    draftRef.current = { ...draftRef.current, ...changes }
    setDraft(draftRef.current)
    setError(null)
    // Keep a local copy so a closed tab or a phone call does not lose the work.
    if (recoveryKey && !saved.current && draftHasContent(draftRef.current))
      writeDraftRecovery(localStorageOrUndefined(), recoveryKey, draftRef.current)
  }

  function restoreRecovered() {
    if (!recovered) return
    draftRef.current = recovered.draft
    setDraft(recovered.draft)
    setRecovered(null)
  }

  function discardRecovered() {
    clearDraftRecovery(localStorageOrUndefined(), recoveryKey)
    setRecovered(null)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    if (event.target !== event.currentTarget) return
    event.preventDefault()
    if (busy || submitting.current) return
    // Keyboard submission must also commit inputs that normally commit on blur.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    if (pendingLines.length) {
      setError('Completa o quita las partidas pendientes antes de guardar.')
      return
    }
    const firstIssue = Object.keys(newEstimateIssues(draftRef.current))[0] as
      | NewEstimateField
      | undefined
    if (firstIssue) {
      setAttempted(true)
      // The field lives in another tab: go there first, or the focus would miss.
      const targetSection = estimateSectionForField(firstIssue)
      const currentSection = resolveEstimateSection(
        section,
        'draft',
        draftRef.current.documentFormat !== 'sections',
      )
      if (targetSection !== currentSection) {
        await navigate({ search: (previous) => ({ ...previous, seccion: targetSection }) })
      }
      focusEstimateField(event.currentTarget, firstIssue)
      return
    }
    if (!event.currentTarget.reportValidity()) return
    submitting.current = true
    setSynchronizing(true)
    setError(null)
    try {
      await synchronizeStoreSaves()
      if (!submitted.current) {
        submitEstimateDraft(draftRef.current)
        submitted.current = true
      }
      setPending(true)
      await synchronizeStoreSaves()
      saved.current = true
      clearDraftRecovery(localStorageOrUndefined(), recoveryKey)
      await navigate({
        to: '/presupuestos/$estimateId',
        params: { estimateId: draftRef.current.id },
        replace: true,
        // This transition only happens after the server confirms the save.
        ignoreBlocker: true,
      })
      if (proposalDraftId) onProposalSaved?.(proposalDraftId)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo crear el presupuesto.')
    } finally {
      submitting.current = false
      setSynchronizing(false)
    }
  }

  function discardPendingLine(id: number) {
    handledLines.current.add(id)
    setPendingLines((previous) => previous.filter((item) => item.id !== id))
    setError(null)
  }

  return (
    <EstimateDraftProvider
      value={{
        estimate: draft,
        patch,
        busy,
        submitted: pending,
        fromProposal: Boolean(proposal),
        issues,
        error:
          error ??
          (pending && status.state === 'error'
            ? (status.message ?? 'No se pudo guardar. Reintenta la creación.')
            : null),
      }}
    >
      <form
        onSubmit={(event) => {
          void submit(event)
        }}
      >
        {recovered ? (
          <div
            role="status"
            className="border-border bg-muted/50 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm"
          >
            <span>
              Hay un borrador sin guardar de{' '}
              {new Date(recovered.savedAt).toLocaleString('es-ES', {
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              })}{' '}
              en este dispositivo. No está guardado en la empresa.
            </span>
            <span className="flex gap-2">
              <Button type="button" size="sm" onPress={restoreRecovered}>
                Recuperar
              </Button>
              <Button type="button" size="sm" variant="outline" onPress={discardRecovered}>
                Descartar
              </Button>
            </span>
          </div>
        ) : null}
        {blocker.status === 'blocked' ? (
          <AlertDialog
            open
            onOpenChange={(open) => {
              if (!open) blocker.reset()
            }}
          >
            <AlertDialogContent size="sm" className="app-dialog--alert">
              <AlertDialogHeader>
                <AlertDialogTitle>¿Descartar este presupuesto?</AlertDialogTitle>
                <AlertDialogDescription>
                  Este presupuesto todavía no está guardado. ¿Quieres descartarlo?
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <Button variant="outline" onPress={() => blocker.reset()}>
                  Seguir editando
                </Button>
                <Button variant="destructive" onPress={() => blocker.proceed()}>
                  Descartar presupuesto
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : null}
        <fieldset disabled={busy} className="min-w-0">
          <EstimateEditorPage
            estimateId={draft.id}
            {...(section ? { section } : {})}
            proposalReview={
              <EstimateProposalReview
                lines={pendingLines}
                onDiscard={discardPendingLine}
                onAdd={(id, line) => {
                  if (handledLines.current.has(id) || submitted.current) return false
                  const result = appendEstimateSuggestion(
                    draftRef.current,
                    { message: 'Partida revisada', lines: [line] },
                    newId,
                  )
                  if (!result.patch.lines) return false
                  patch(draftRef.current.id, result.patch)
                  discardPendingLine(id)
                  return true
                }}
              />
            }
          />
        </fieldset>
      </form>
    </EstimateDraftProvider>
  )
}
