import { useQueryClient } from '@tanstack/react-query'
import type { UIMessage } from 'ai'
import { useCallback, useRef, useState } from 'react'

import { can, type AuthSession } from '@/features/auth'
import { clientTypesQuery } from '@/features/clients/application/client-types'
import { saveChatClient } from '@/features/clients/application/save-chat-client'
import { saveChatEstimate } from '@/features/estimates/application/save-chat-estimate'

import { autoSaveCandidates } from '../application/assistant-autosave'
import type { ClientProposal } from '../domain/chat-tools'
import type { useEstimateReviews } from './estimate-reviews-context'

type Options = {
  tenantId: string
  userId: string
  session: AuthSession | null
  /** False until the assistant is available for this account. */
  enabled: boolean
  estimateReviews: ReturnType<typeof useEstimateReviews>
  /** True while an estimate is open in the editor; Lía then never saves a second one. */
  isEditorOpen: () => boolean
  /** Opens the review form for a client that could not be created safely. */
  onReviewClient: (proposal: ClientProposal, toolCallId: string) => void
  onNotice: (message: string) => void
}

/**
 * Saves what Lía proposed when a reply finishes: a complete new estimate becomes a draft (never
 * sent) and a valid, clearly new client is created. Doubtful clients go to the review form.
 */
export function useAssistantAutoSave(options: Options) {
  const queryClient = useQueryClient()
  const handled = useRef(new Set<string>())
  const savingRef = useRef(false)
  const [saving, setSaving] = useState(false)
  const [autoSavedClient, setAutoSavedClient] = useState<{ id: string; clientId: string } | null>(
    null,
  )

  /** Marks the estimate as being saved, by Lía or by the typed command, until it settles. */
  const trackSave = useCallback(async <T>(save: Promise<T>): Promise<T> => {
    savingRef.current = true
    setSaving(true)
    try {
      return await save
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }, [])

  function saveEstimate(
    item: Extract<ReturnType<typeof autoSaveCandidates>[number], { kind: 'estimate' }>,
  ) {
    const { estimateReviews, session, tenantId, userId, onNotice } = options
    if (
      !estimateReviews ||
      options.isEditorOpen() ||
      savingRef.current ||
      estimateReviews.byMessage(item.key) ||
      !can(session?.role, 'estimates:write')
    )
      return
    handled.current.add(item.key)
    const review = estimateReviews.stage(item.key, item.toolCallId, item.proposal, 'chat')
    void trackSave(
      saveChatEstimate({
        tenantId,
        userId,
        session,
        draftId: review.draftId,
        proposal: item.proposal,
      }),
    )
      .then((result) => {
        if (result.saved) estimateReviews.markSaved(result.id)
        else onNotice(result.reason)
      })
      .catch(() =>
        onNotice('No pude guardar el borrador. Revisa el presupuesto antes de guardarlo.'),
      )
  }

  function saveClient(
    item: Extract<ReturnType<typeof autoSaveCandidates>[number], { kind: 'client' }>,
  ) {
    const { session, tenantId, userId, enabled, onReviewClient } = options
    if (!enabled || !can(session?.role, 'clients:write')) return
    handled.current.add(item.key)
    const review = () => onReviewClient(item.proposal, item.toolCallId)
    void queryClient
      .ensureQueryData(clientTypesQuery(tenantId))
      .then(
        (types) => types[0]?.value,
        () => undefined,
      )
      .then((kind) =>
        saveChatClient({
          tenantId,
          userId,
          session,
          proposal: item.proposal,
          ...(kind ? { kind } : {}),
        }),
      )
      .then((result) => {
        if (result.saved) setAutoSavedClient({ id: item.toolCallId, clientId: result.id })
        else review()
      })
      .catch(review)
  }

  return {
    saving,
    isSaving: () => savingRef.current,
    trackSave,
    autoSavedClient,
    /** Call once when a reply has finished successfully. */
    run(message: UIMessage) {
      for (const item of autoSaveCandidates(message, handled.current)) {
        if (item.kind === 'estimate') saveEstimate(item)
        else saveClient(item)
      }
    },
    /** Forget what was handled, for a new conversation. */
    reset() {
      handled.current.clear()
      setAutoSavedClient(null)
    },
  }
}
