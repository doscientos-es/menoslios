import { queryOptions } from '@tanstack/react-query'
import { z } from 'zod'

import { AppCheckError } from '@/shared/lib/app-error-feedback'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

const statusSchema = z.object({
  stage: z.enum(['selection', 'pending', 'booking', 'complete', 'billing_issue']),
  failed: z.boolean(),
  booking_reference: z.string().uuid().nullable(),
  appointment_at: z.string().nullable(),
})

export const companyOnboardingQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ['company-onboarding', tenantId],
    staleTime: 0,
    queryFn: async () => {
      const { data, error, status } = await createBrowserSupabaseClient().rpc(
        'company_onboarding_status',
        {
          p_tenant: tenantId,
        },
      )
      if (error) throw new AppCheckError('onboarding', status)
      const result = statusSchema.nullable().safeParse(data)
      if (!result.success) throw new AppCheckError('onboarding')
      return result.data
    },
  })

export function onboardingDestination(
  stage: z.infer<typeof statusSchema>['stage'] | undefined,
  path: string,
) {
  if (path === '/nueva-contrasena') return null
  const pending = stage !== undefined && stage !== 'complete'
  if (path === '/bienvenida') return pending ? null : '/'
  return pending ? '/bienvenida' : null
}

const sandboxStatusSchema = z.object({
  status: z.enum(['ready', 'pending', 'succeeded', 'failed', 'expired', 'unavailable']).nullable(),
})

export const onboardingSandboxQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ['onboarding-sandbox', tenantId],
    retry: false,
    staleTime: 0,
    refetchInterval: (query) => (query.state.data === 'pending' ? 3500 : false),
    queryFn: async () => {
      const { data, error } = await createBrowserSupabaseClient().functions.invoke('billing', {
        body: { action: 'onboarding-sandbox-status', tenantId },
      })
      const parsed = sandboxStatusSchema.safeParse(data)
      if (error || !parsed.success) throw new AppCheckError('onboarding')
      return parsed.data.status
    },
  })
