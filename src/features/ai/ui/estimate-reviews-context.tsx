import { createContext, useContext, useRef, useState, type ReactNode } from 'react'

import { newId } from '@/shared/store/store'

import {
  persistEstimateReviews,
  readEstimateReviews,
  type EstimateReview,
} from '../application/estimate-review-handoff'
import type { EstimateDraftProposal } from '../domain/chat-tools'

type EstimateReviews = {
  byMessage: (key: string) => EstimateReview | undefined
  byDraftId: (draftId: string) => EstimateReview | undefined
  stage: (
    key: string,
    toolCallId: string,
    proposal: EstimateDraftProposal,
    source?: EstimateReview['source'],
  ) => EstimateReview
  markSaved: (draftId: string) => void
  completedToolIds: ReadonlySet<string>
}

const EstimateReviewsContext = createContext<EstimateReviews | null>(null)

export function useEstimateReviews() {
  return useContext(EstimateReviewsContext)
}

/** A pending handoff can survive a reload in this tab, for the same company and user only. */
export function EstimateReviewsProvider({
  children,
  scope,
}: {
  children: ReactNode
  scope?: string
}) {
  const [initial] = useState(() =>
    scope ? readEstimateReviews(scope) : new Map<string, EstimateReview>(),
  )
  const reviews = useRef(initial)
  const persist = () => {
    if (scope) persistEstimateReviews(scope, reviews.current)
  }
  const [completedToolIds, setCompletedToolIds] = useState<ReadonlySet<string>>(() => new Set())
  const value: EstimateReviews = {
    byMessage: (key) => reviews.current.get(key),
    byDraftId: (draftId) => [...reviews.current.values()].find((item) => item.draftId === draftId),
    stage: (key, toolCallId, proposal, source = 'editor') => {
      const current = reviews.current.get(key)
      if (current) {
        if (!current.saved && source === 'editor') current.source = 'editor'
        persist()
        return current
      }
      const review = {
        draftId: newId(),
        toolCallId,
        proposal,
        saved: false,
        source,
        stagedAt: Date.now(),
      }
      reviews.current.set(key, review)
      persist()
      return review
    },
    markSaved: (draftId) => {
      const review = [...reviews.current.values()].find((item) => item.draftId === draftId)
      if (!review || review.saved) return
      review.saved = true
      persist()
      setCompletedToolIds((previous) => new Set(previous).add(review.toolCallId))
    },
    completedToolIds,
  }
  return <EstimateReviewsContext.Provider value={value}>{children}</EstimateReviewsContext.Provider>
}
