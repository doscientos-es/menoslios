import { queryOptions } from '@tanstack/react-query'

import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

import { onboardingRegistrationsSchema, type OnboardingStage } from '../domain/platform-onboarding'

export const platformOnboardingQuery = (
  userId: string,
  search: string,
  stage: OnboardingStage | undefined,
  offset: number,
) =>
  queryOptions({
    queryKey: ['platform-onboarding', userId, search, stage ?? null, offset],
    queryFn: async ({ signal }) => {
      const { data, error } = await createBrowserSupabaseClient()
        .rpc('superadmin_onboarding_registrations', {
          p_search: search,
          p_stage: stage ?? null,
          p_offset: offset,
        })
        .abortSignal(signal)
      const parsed = onboardingRegistrationsSchema.safeParse(data)
      if (error || !parsed.success) throw new Error('No se pudieron cargar las altas.')
      return parsed.data
    },
  })
