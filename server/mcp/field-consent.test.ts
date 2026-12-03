import type { SupabaseClient } from '@supabase/supabase-js'
import { expect, it, vi } from 'vitest'

import { fieldReportScope, onlyFieldReport, pilotFieldReportAccess } from './field-consent'

it('a field connection can never request clients, estimates, office or work scopes', () => {
  expect(onlyFieldReport(['clients:read', 'office:read', 'work:draft', fieldReportScope])).toEqual([
    fieldReportScope,
  ])
  expect(onlyFieldReport(['clients:read'])).toEqual([])
})

it('only a boolean true for the authenticated company opens field access', async () => {
  const rpc = vi
    .fn()
    .mockResolvedValueOnce({ data: true, error: null })
    .mockResolvedValueOnce({ data: true, error: { code: '42501' } })
    .mockResolvedValueOnce({ data: 'true', error: null })
  const client = { rpc } as unknown as SupabaseClient
  await expect(pilotFieldReportAccess(client, 'empresa-prueba')).resolves.toBe(true)
  expect(rpc).toHaveBeenCalledWith('mcp_my_field_report_access', { p_tenant: 'empresa-prueba' })
  await expect(pilotFieldReportAccess(client, 'empresa-prueba')).resolves.toBe(false)
  await expect(pilotFieldReportAccess(client, 'empresa-prueba')).resolves.toBe(false)
})
