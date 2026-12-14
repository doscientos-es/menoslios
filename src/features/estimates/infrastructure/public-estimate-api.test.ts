import { beforeEach, expect, it, vi } from 'vitest'

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }))

vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({ functions: { invoke } }),
}))
vi.mock('@/shared/store/supabase-mappers', () => ({
  clientFromRow: vi.fn(),
  estimateFromRow: vi.fn(() => ({ status: 'sent' })),
  tenantFromRow: vi.fn(() => ({})),
}))

import { respondToPublicEstimate } from '../application/public-estimate-actions'
import { callPublicEstimate } from './public-estimate-api'

beforeEach(() => invoke.mockReset())

it('recognizes only allowed fiscal field names without echoing unexpected server data', async () => {
  invoke.mockResolvedValue({
    data: {
      estimate: {},
      tenant: {},
      client: null,
      publicationSource: 'publication',
      fiscal_requirements: ['city', 'postalCode', 'city', 'unexpected'],
    },
    error: null,
  })
  const result = await callPublicEstimate('token', 'view')
  expect(result).toMatchObject({ ok: true, data: { fiscalRequirements: ['postalCode', 'city'] } })
})

it('exposes only invoices with a positive balance and tells apart "none owed" from "unknown"', async () => {
  const base = { estimate: {}, tenant: {}, client: null, publicationSource: 'publication' }
  invoke.mockResolvedValueOnce({
    data: {
      ...base,
      pending_invoices: [
        { number: 'F-1', outstanding_cents: 18000, due_date: '2026-12-20' },
        { number: 'F-2', outstanding_cents: 0, due_date: '2026-12-20' },
        { number: 7, outstanding_cents: 100, due_date: '2026-12-20' },
        { outstanding_cents: 100 },
      ],
    },
    error: null,
  })
  expect(await callPublicEstimate('token', 'view')).toMatchObject({
    ok: true,
    data: { pendingInvoices: [{ number: 'F-1', outstandingCents: 18000, dueDate: '2026-12-20' }] },
  })
  invoke.mockResolvedValueOnce({ data: { ...base, pending_invoices: [] }, error: null })
  expect(await callPublicEstimate('token', 'view')).toMatchObject({
    data: { pendingInvoices: [] },
  })
  invoke.mockResolvedValueOnce({ data: base, error: null })
  const unknown = await callPublicEstimate('token', 'view')
  expect(unknown.ok && 'pendingInvoices' in unknown.data).toBe(false)
})

it('submits fiscal data with the signature and exposes missing-field errors without losing their keys', async () => {
  invoke.mockResolvedValue({
    data: null,
    error: {
      context: {
        json: async () => ({ error: 'fiscal_data_required', fiscal_requirements: ['city'] }),
      },
    },
  })
  const signature = [
    [
      { x: 0.1, y: 0.2 },
      { x: 0.3, y: 0.4 },
    ],
  ]
  expect(
    await respondToPublicEstimate('token', 'accept', 'Firmante', signature, {
      postalCode: '08301',
    }),
  ).toEqual({ ok: false, error: 'fiscal_data_required', fiscalRequirements: ['city'] })
  expect(invoke).toHaveBeenLastCalledWith('public-estimate', {
    body: {
      token: 'token',
      action: 'accept',
      name: 'Firmante',
      signature,
      fiscal: { postalCode: '08301' },
    },
  })
  await respondToPublicEstimate('token', 'reject', 'Firmante', undefined, { postalCode: '08301' })
  expect(invoke).toHaveBeenLastCalledWith('public-estimate', {
    body: { token: 'token', action: 'reject', name: 'Firmante' },
  })
})
