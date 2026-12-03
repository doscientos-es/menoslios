import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

import {
  matchWorkCenter,
  stagedWorkReviewSchema,
  workReviewInputSchema,
  type workReviewRequestSchema,
  type WorkReviewInput,
} from '../../src/shared/domain/mcp-work-review'
import type { EstimateReviewStore } from './estimate-review'
import type { MenosLiosMcpGrant } from './menoslios-mcp'
import { appOrigin } from './pilot-config'
import { pilotCompanyAccess } from './pilot-supabase'

const lifetime = 15 * 60
type Identity = Pick<MenosLiosMcpGrant, 'userId' | 'companyId'>
const keyFor = (actor: Identity, reviewId: string) =>
  `ml-work-review:v1:${actor.userId}:${actor.companyId}:${reviewId}`

const stored = z.object({ expiresAt: z.number().int(), proposal: stagedWorkReviewSchema })
const centerRows = z.array(z.object({ id: z.string().uuid(), name: z.string() }))

export async function stageWorkReview(
  db: SupabaseClient,
  store: EstimateReviewStore,
  grant: MenosLiosMcpGrant,
  input: WorkReviewInput,
) {
  if (!(await pilotCompanyAccess(db, grant.companyId, grant.userId)))
    throw new Error('Review access denied')
  const proposal = workReviewInputSchema.parse(input)
  const { data: client, error: clientError } = await db
    .from('clients')
    .select('id,name')
    .eq('tenant_id', grant.companyId)
    .eq('id', proposal.clientId)
    .is('archived_at', null)
    .maybeSingle()
  if (clientError || !client) throw new Error('Client unavailable')

  const { data, error } = await db
    .from('service_locations')
    .select('id,name')
    .eq('tenant_id', grant.companyId)
    .eq('client_id', proposal.clientId)
    .eq('active', true)
    .in('kind', ['service', 'both'])
    .order('name')
    .order('id')
    .limit(101)
  if (error) throw new Error('Service locations unavailable')
  const centers = centerRows.parse(data ?? [])
  const locationId = centers.length > 100 ? null : matchWorkCenter(centers, proposal.centerName)
  const review = stagedWorkReviewSchema.parse({ ...proposal, clientName: client.name, locationId })
  const reviewId = crypto.randomUUID()
  await store.put(
    keyFor(grant, reviewId),
    JSON.stringify({
      expiresAt: Date.now() + lifetime * 1000,
      proposal: review,
    }),
    { expirationTtl: lifetime },
  )
  const url = new URL('/trabajos', appOrigin)
  url.searchParams.set('mcpReview', reviewId)
  return { reviewUrl: url.href }
}

export async function getWorkReview(
  db: SupabaseClient,
  store: EstimateReviewStore,
  input: z.infer<typeof workReviewRequestSchema>,
  accessToken: string,
) {
  const { data: user, error } = await db.auth.getUser(accessToken)
  const userId = user.user?.id
  if (error || !userId || !(await pilotCompanyAccess(db, input.companyId, userId))) return null
  return readStoredWorkReview(store, { userId, companyId: input.companyId }, input.reviewId)
}

export async function readStoredWorkReview(
  store: EstimateReviewStore,
  identity: Identity,
  reviewId: string,
  now = Date.now(),
) {
  const raw = await store.get(keyFor(identity, reviewId))
  if (!raw) return null
  const result = stored.safeParse(JSON.parse(raw) as unknown)
  return result.success && result.data.expiresAt > now ? result.data.proposal : null
}
