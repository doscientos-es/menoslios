import { z } from 'zod'

export const workReviewKinds = ['installation', 'repair', 'maintenance', 'other'] as const
const uuid = z.string().uuid()
const optionalText = (limit: number) => z.string().trim().min(1).max(limit).optional()
export const planningHintsSchema = z
  .object({
    preferredDay: z.string().date().optional(),
    preferredTime: z
      .string()
      .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
      .optional(),
    assigneeName: optionalText(120),
  })
  .strict()
  .refine((value) => !value.preferredTime || Boolean(value.preferredDay), {
    message: 'Indica la fecha junto con la hora.',
    path: ['preferredTime'],
  })

export const workReviewInputSchema = z
  .object({
    clientId: uuid,
    title: z.string().trim().min(1).max(200),
    kind: z.enum(workReviewKinds),
    summary: z.string().trim().min(1).max(2000),
    centerName: optionalText(160),
    hints: planningHintsSchema.optional(),
  })
  .strict()

export const stagedWorkReviewSchema = workReviewInputSchema
  .extend({
    clientName: z.string(),
    locationId: uuid.nullable(),
  })
  .strict()

export const workReviewRequestSchema = z.object({ reviewId: uuid, companyId: uuid }).strict()

export const workPlanNavigationSchema = z.object({
  mcpWorkPlan: z.object({
    userId: uuid,
    companyId: uuid,
    workOrderId: uuid,
    hints: planningHintsSchema,
  }),
})

export type WorkReviewInput = z.infer<typeof workReviewInputSchema>
export type StagedWorkReview = z.infer<typeof stagedWorkReviewSchema>
export type WorkPlanningHints = z.infer<typeof planningHintsSchema>

export function formatWorkPlanningHints(hints?: WorkPlanningHints) {
  if (!hints) return ''
  return [
    hints.preferredDay && [hints.preferredDay, hints.preferredTime].filter(Boolean).join(' a las '),
    hints.assigneeName,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function normalizeWorkCenterName(value: string) {
  return value.trim().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').toLowerCase()
}

export function matchWorkCenter(
  centers: readonly { id: string; name: string }[],
  requested?: string,
) {
  const match = requested
    ? centers.filter(
        (center) => normalizeWorkCenterName(center.name) === normalizeWorkCenterName(requested),
      )
    : centers
  return match.length === 1 ? (match[0]?.id ?? null) : null
}
