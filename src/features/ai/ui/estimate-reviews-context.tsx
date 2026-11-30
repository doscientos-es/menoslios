import { createContext, useContext, useRef, useState, type ReactNode } from 'react'

import { newId } from '@/shared/store/store'

import type { EstimateDraftProposal } from '../domain/chat-tools'

type EstimateReview = {
  draftId: string
  toolCallId: string
  proposal: EstimateDraftProposal
  saved: boolean
  source: 'editor' | 'chat'
}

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

/** A handoff lasts only for this company and signed-in user. Details never enter the URL. */
export function EstimateReviewsProvider({ children }: { children: ReactNode }) {
  const reviews = useRef(new Map<string, EstimateReview>())
  const [completedToolIds, setCompletedToolIds] = useState<ReadonlySet<string>>(() => new Set())
  const value: EstimateReviews = {
    byMessage: (key) => reviews.current.get(key),
    byDraftId: (draftId) => [...reviews.current.values()].find((item) => item.draftId === draftId),
    stage: (key, toolCallId, proposal, source = 'editor') => {
      const current = reviews.current.get(key)
      if (current) {
        if (!current.saved && source === 'editor') current.source = 'editor'
        return current
      }
      const review = { draftId: newId(), toolCallId, proposal, saved: false, source }
      reviews.current.set(key, review)
      return review
    },
    markSaved: (draftId) => {
      const review = [...reviews.current.values()].find((item) => item.draftId === draftId)
      if (!review || review.saved) return
      review.saved = true
      setCompletedToolIds((previous) => new Set(previous).add(review.toolCallId))
    },
    completedToolIds,
  }
  return <EstimateReviewsContext.Provider value={value}>{children}</EstimateReviewsContext.Provider>
}
