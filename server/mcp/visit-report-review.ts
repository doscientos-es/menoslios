import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

import { visitReportSuggestionSchema } from '../../src/features/ai/domain/visit-report-suggestion'
import {
  mcpVisitReportPagePath,
  mcpVisitReportScope,
} from '../../src/shared/domain/mcp-visit-report'
import { onlyFieldReport } from './field-consent'
import type { MenosLiosMcpGrant } from './menoslios-mcp'
import { appOrigin } from './pilot-config'

type ReviewIdentity = Pick<MenosLiosMcpGrant, 'userId' | 'companyId'>

export type VisitReportReviewStore = {
  get(key: string): Promise<string | null>
  put(key: string, value: string, options: { expirationTtl: number }): Promise<void>
}

const uuid = z.string().uuid()
const reviewLifetime = 15 * 60
const lookupLimit = 10
const candidateLimit = 25
const openStates = ['scheduled', 'in_progress'] as const
const eligibleVisit = z.object({
  id: uuid,
  title: z.string(),
  status: z.enum(openStates),
  scheduled_start_at: z.string(),
  scheduled_end_at: z.string(),
})

export const visitReportStageInput = z
  .object({ visitId: uuid, suggestion: visitReportSuggestionSchema })
  .strict()
  .refine(({ suggestion }) => Object.values(suggestion).some(Boolean))

const visitReportReview = z.object({ visitId: uuid, suggestion: visitReportSuggestionSchema })
const storedReview = visitReportReview.extend({ expiresAt: z.number().int() })

export const visitReportReviewRequest = z.object({ reviewId: uuid, companyId: uuid }).strict()

export type VisitReportStageInput = z.input<typeof visitReportStageInput>

export type McpVisitReportOperations = {
  listEligibleVisits(
    grant: MenosLiosMcpGrant,
    day: string,
  ): Promise<{
    visits: { visitId: string; title: string; startsAt: string; endsAt: string }[]
    truncated: boolean
  }>
  prepareVisitReport(
    grant: MenosLiosMcpGrant,
    input: VisitReportStageInput,
  ): Promise<{ reviewUrl: string }>
}

export async function visitReportConnectionRole(
  db: SupabaseClient,
  companyId: string,
  userId: string,
) {
  const { data, error } = await db
    .from('memberships')
    .select('role')
    .eq('tenant_id', companyId)
    .eq('user_id', userId)
    .maybeSingle()
  if (error || !data) return null
  if (data.role === 'owner' || data.role === 'admin') return 'office'
  if (data.role === 'technician' || data.role === 'user') return 'assigned'
  return null
}

const reviewKey = (grant: ReviewIdentity, reviewId: string) =>
  `ml-visit-report-review:v1:${grant.userId}:${grant.companyId}:${reviewId}`

/** Use the same assignment, company access, open-status and Lía gate as the app editor. */
export async function hasVisitReportAccess(db: SupabaseClient, companyId: string, visitId: string) {
  const { data, error } = await db.rpc('ai_my_visit_report_access', {
    p_tenant: companyId,
    p_visit: visitId,
  })
  return !error && data === true
}

export function createVisitReportOperations(
  db: SupabaseClient,
  store: VisitReportReviewStore,
): McpVisitReportOperations {
  async function requireReportGrant(grant: MenosLiosMcpGrant) {
    if (!grant.scopes.includes(mcpVisitReportScope)) throw new Error('Visit report access denied')
    const role = await visitReportConnectionRole(db, grant.companyId, grant.userId)
    // An old office token must not silently become a technician's grant after a role change.
    if (
      !role ||
      (role === 'assigned' && onlyFieldReport(grant.scopes).length !== grant.scopes.length)
    )
      throw new Error('Visit report access denied')
    return role
  }

  return {
    async listEligibleVisits(grant, day) {
      const role = await requireReportGrant(grant)
      const args = { p_tenant_id: grant.companyId, p_from: day, p_to: day }
      const visits =
        role === 'office'
          ? db.rpc('list_office_visits', { ...args, p_assigned_user_id: null, p_page: 0 })
          : db.rpc('my_assigned_visits', args)
      const { data, error } = await visits
        .select('id,title,status,scheduled_start_at,scheduled_end_at')
        .in('status', [...openStates])
        .limit(candidateLimit)
      if (error) throw new Error('Could not read eligible visits')
      const candidates = eligibleVisit.array().parse(data ?? [])
      const permissions = await Promise.all(
        candidates.map(({ id }) => hasVisitReportAccess(db, grant.companyId, id)),
      )
      const eligible = candidates.filter((_, index) => permissions[index])
      return {
        visits: eligible
          .slice(0, lookupLimit)
          .map(({ id, title, scheduled_start_at, scheduled_end_at }) => ({
            visitId: id,
            title,
            startsAt: scheduled_start_at,
            endsAt: scheduled_end_at,
          })),
        truncated: candidates.length >= candidateLimit || eligible.length > lookupLimit,
      }
    },
    async prepareVisitReport(grant, rawInput) {
      const input = visitReportStageInput.parse(rawInput)
      await requireReportGrant(grant)
      if (!(await hasVisitReportAccess(db, grant.companyId, input.visitId)))
        throw new Error('Visit report access denied')

      const reviewId = crypto.randomUUID()
      await store.put(
        reviewKey(grant, reviewId),
        JSON.stringify({ ...input, expiresAt: Date.now() + reviewLifetime * 1000 }),
        { expirationTtl: reviewLifetime },
      )
      const reviewUrl = new URL(mcpVisitReportPagePath, appOrigin)
      reviewUrl.searchParams.set('review', reviewId)
      return { reviewUrl: reviewUrl.href }
    },
  }
}

export async function getVisitReportReview(
  db: SupabaseClient,
  store: VisitReportReviewStore,
  input: z.infer<typeof visitReportReviewRequest>,
  accessToken: string,
  now = Date.now(),
) {
  const { data, error } = await db.auth.getUser(accessToken)
  const userId = data?.user?.id
  if (error || !userId || !(await visitReportConnectionRole(db, input.companyId, userId)))
    return null
  const raw = await store.get(reviewKey({ userId, companyId: input.companyId }, input.reviewId))
  if (!raw) return null
  const parsed = storedReview.safeParse(JSON.parse(raw) as unknown)
  if (!parsed.success || parsed.data.expiresAt <= now) return null
  if (!(await hasVisitReportAccess(db, input.companyId, parsed.data.visitId))) return null
  return { visitId: parsed.data.visitId, suggestion: parsed.data.suggestion }
}
