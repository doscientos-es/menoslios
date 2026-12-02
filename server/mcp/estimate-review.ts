import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

import {
  estimateDraftProposalSchema,
  type EstimateDraftProposal,
} from '../../src/features/ai/domain/chat-tools'
import type { MenosLiosMcpGrant } from './menoslios-mcp'
import { appOrigin } from './pilot-config'
import { pilotCompanyAccess } from './pilot-supabase'

export type EstimateReviewStore = {
  get(key: string): Promise<string | null>
  put(key: string, value: string, options: { expirationTtl: number }): Promise<void>
}

const keyFor = (grant: Pick<MenosLiosMcpGrant, 'userId' | 'companyId'>, reviewId: string) =>
  `ml-estimate-review:v1:${grant.userId}:${grant.companyId}:${reviewId}`

const reviewLifetimeSeconds = 15 * 60
const storedProposal = z.object({
  expiresAt: z.number().int(),
  proposal: estimateDraftProposalSchema,
})

export const estimateReviewRequest = z
  .object({
    reviewId: z.string().uuid(),
    companyId: z.string().uuid(),
  })
  .strict()

export async function stageEstimateReview(
  db: SupabaseClient,
  store: EstimateReviewStore,
  grant: MenosLiosMcpGrant,
  rawProposal: EstimateDraftProposal,
) {
  if (!(await pilotCompanyAccess(db, grant.companyId, grant.userId)))
    throw new Error('Review access denied')
  const proposal = estimateDraftProposalSchema.parse(rawProposal)
  if (!proposal.title || !proposal.clientId || !proposal.suggestion.lines.length)
    throw new Error('Review requires a title, client and lines')
  const client = await db
    .from('clients')
    .select('id')
    .eq('tenant_id', grant.companyId)
    .eq('id', proposal.clientId)
    .maybeSingle()
  if (client.error || !client.data) throw new Error('Client unavailable')

  const reviewId = crypto.randomUUID()
  await store.put(
    keyFor(grant, reviewId),
    JSON.stringify({
      expiresAt: Date.now() + reviewLifetimeSeconds * 1000,
      proposal,
    }),
    { expirationTtl: reviewLifetimeSeconds },
  )
  const reviewUrl = new URL('/presupuestos/nuevo', appOrigin)
  reviewUrl.searchParams.set('mcpReview', reviewId)
  reviewUrl.searchParams.set('format', 'table')
  reviewUrl.searchParams.set('purpose', 'work')
  return { reviewUrl: reviewUrl.href }
}

export async function getEstimateReview(
  db: SupabaseClient,
  store: EstimateReviewStore,
  input: z.infer<typeof estimateReviewRequest>,
  accessToken: string,
) {
  const { data: user, error } = await db.auth.getUser(accessToken)
  const userId = user.user?.id
  if (error || !userId || !(await pilotCompanyAccess(db, input.companyId, userId))) return null
  return readStoredEstimateReview(store, { userId, companyId: input.companyId }, input.reviewId)
}

export async function readStoredEstimateReview(
  store: EstimateReviewStore,
  grant: Pick<MenosLiosMcpGrant, 'userId' | 'companyId'>,
  reviewId: string,
  now = Date.now(),
) {
  const raw = await store.get(keyFor(grant, reviewId))
  if (!raw) return null
  const result = storedProposal.safeParse(JSON.parse(raw) as unknown)
  if (!result.success || result.data.expiresAt <= now) return null
  return result.data.proposal
}
