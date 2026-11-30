import { z } from 'zod'

import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

const reviewSchema = z.object({
  token: z.string().min(1).max(150),
  number: z.string().min(1),
  title: z.string().min(1),
  subject: z.string().min(1),
  to: z.string().email(),
  totalCents: z.number().int().nonnegative(),
  draft: z.boolean(),
  channel: z.literal('email'),
})

export type EstimateEmailReview = z.infer<typeof reviewSchema>

export class EstimateEmailReviewError extends Error {
  constructor(readonly code: string) {
    super(code)
  }
}

async function invokeReview(
  tenantId: string,
  id: string,
  action: { mode: 'preview' } | { mode: 'confirm'; token: string },
) {
  const { data, error } = await createBrowserSupabaseClient().functions.invoke<unknown>(
    'review-estimate-email',
    { body: { tenantId, id, action } },
  )
  if (!error) return data
  const context = (error as { context?: { json?: () => Promise<{ error?: unknown }> } }).context
  const response = await context?.json?.().catch(() => null)
  throw new EstimateEmailReviewError(
    typeof response?.error === 'string' ? response.error : 'unavailable',
  )
}

export async function loadEstimateEmailReview(tenantId: string, id: string) {
  const data = await invokeReview(tenantId, id, { mode: 'preview' })
  const result = reviewSchema.safeParse(data)
  if (!result.success) throw new EstimateEmailReviewError('unavailable')
  return result.data
}

export async function confirmEstimateEmail(
  tenantId: string,
  id: string,
  review: EstimateEmailReview,
): Promise<void> {
  const data = await invokeReview(tenantId, id, { mode: 'confirm', token: review.token })
  const result = z.object({ to: z.literal(review.to) }).safeParse(data)
  if (!result.success) throw new EstimateEmailReviewError('unavailable')
}
