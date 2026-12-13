import { z } from 'zod'

export const onboardingStages = [
  'selection',
  'pending',
  'billing_issue',
  'booking',
  'complete',
  'archived',
] as const
const stageSchema = z.enum(onboardingStages)

export type OnboardingStage = z.infer<typeof stageSchema>

export const onboardingRegistrationsSchema = z.object({
  rows: z.array(
    z.object({
      id: z.string().uuid(),
      name: z.string(),
      created_at: z.string().datetime({ offset: true }),
      stage: stageSchema,
      appointment_at: z.string().datetime({ offset: true }).nullable(),
    }),
  ),
  total: z.number().int().nonnegative(),
})
