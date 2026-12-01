import { z } from 'zod'

import {
  clearEstimateHandoff,
  getEstimateHandoff,
  setEstimateHandoff,
} from '@/shared/lib/estimate-handoff-storage'

import { estimateDraftProposalSchema } from '../domain/chat-tools'

const reviewSchema = z.object({
  draftId: z.string().uuid(),
  toolCallId: z.string(),
  proposal: estimateDraftProposalSchema,
  saved: z.literal(false),
  source: z.enum(['editor', 'chat']),
  stagedAt: z.number(),
})
const envelopeSchema = z.object({
  scope: z.string(),
  entries: z.array(z.tuple([z.string(), reviewSchema])).max(8),
})
type PendingReview = z.infer<typeof reviewSchema>
const ttl = 30 * 60 * 1000

export type EstimateReview = Omit<PendingReview, 'saved'> & { saved: boolean }

export function readEstimateReviews(
  scope: string,
  snapshot = getEstimateHandoff(),
  now = Date.now(),
): Map<string, EstimateReview> {
  try {
    const data = envelopeSchema.safeParse(JSON.parse(snapshot ?? 'null'))
    if (!data.success || data.data.scope !== scope) return new Map()
    return new Map(
      data.data.entries.filter(([, review]) => {
        const age = now - review.stagedAt
        return age >= 0 && age < ttl
      }),
    )
  } catch {
    return new Map()
  }
}

export function persistEstimateReviews(
  scope: string,
  reviews: ReadonlyMap<string, EstimateReview>,
  now = Date.now(),
) {
  const entries = [...reviews.entries()]
    .filter(([, review]) => !review.saved && now - review.stagedAt < ttl)
    .slice(-8)
  if (entries.length) setEstimateHandoff(JSON.stringify({ scope, entries }))
  else clearEstimateHandoff()
}
