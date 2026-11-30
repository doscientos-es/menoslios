import { queryOptions } from '@tanstack/react-query'

import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

export const manualCompanyModes = [
  { id: 'test', label: 'Prueba' },
  { id: 'courtesy', label: 'Cortesía' },
  { id: 'external', label: 'Facturación externa' },
] as const

export type ManualCompanyMode = (typeof manualCompanyModes)[number]['id']
export type ManualCompanyFields = {
  p_plan: string
  p_period: 'month' | 'year'
  p_seats: number
  p_until: string | null
  p_vat: number
}

export type ManualCompanyAccess = {
  mode: ManualCompanyMode
  seats: number | null
  vat: number
  until: string | null
  updated_at: string
}

type ManualCompanyCreate = ManualCompanyFields & {
  p_request: string
  p_name: string
  p_owner_email: string
  p_mode: ManualCompanyMode
  p_modules: string[]
}

const knownErrors = new Set(['22023', 'P0001', '40001', '42501'])

export async function createManualCompany(input: ManualCompanyCreate): Promise<string> {
  const { data, error } = await createBrowserSupabaseClient().rpc(
    'superadmin_create_manual_company',
    input,
  )
  if (error || typeof data !== 'string') {
    throw new Error(
      error && knownErrors.has(error.code) ? error.message : 'No se pudo crear la empresa.',
    )
  }
  return data
}

export const manualCompanyQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ['platform-manual-company', tenantId],
    queryFn: async (): Promise<ManualCompanyAccess | null> => {
      const { data, error } = await createBrowserSupabaseClient().rpc('superadmin_manual_company', {
        p_tenant: tenantId,
      })
      if (error?.code === 'PGRST202') return null // The migration can follow the app preview.
      if (error) throw new Error('No se pudo comprobar el acceso manual.')
      return data as ManualCompanyAccess | null
    },
  })

export async function updateManualCompany(
  input: ManualCompanyFields & { p_tenant: string; p_expected: string },
) {
  const { error } = await createBrowserSupabaseClient().rpc(
    'superadmin_update_manual_company',
    input,
  )
  if (error)
    throw new Error(
      knownErrors.has(error.code) ? error.message : 'No se pudieron guardar los cambios.',
    )
}

export async function grantCompanyCourtesy(tenantId: string): Promise<void> {
  const { error } = await createBrowserSupabaseClient().rpc('superadmin_grant_company_courtesy', {
    p_tenant: tenantId,
  })
  if (error) {
    throw new Error(
      knownErrors.has(error.code) ? error.message : 'No se pudo conceder la cortesía.',
    )
  }
}
