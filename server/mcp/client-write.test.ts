import { createClient } from '@supabase/supabase-js'
import { expect, it, vi } from 'vitest'

import { clientWriteOperations } from './client-write'

const id = '10000000-0000-4000-8000-000000000001'
const grant = {
  userId: id,
  companyId: '10000000-0000-4000-8000-000000000002',
  scopes: ['clients:write'] as const,
}
const input = {
  operationId: id,
  name: 'Cliente ficticio',
  taxId: '',
  email: '',
  phone: '',
  address: '',
  billingAddress: '',
  notes: '',
}

it('requires current membership and keeps every write in the connected company', async () => {
  const calls: { url: URL; method: string; body: unknown }[] = []
  const db = createClient('https://fixture.supabase.co', 'synthetic-key', {
    auth: { persistSession: false },
    global: {
      fetch: async (target, init) => {
        calls.push({
          url: new URL(
            typeof target === 'string' ? target : target instanceof URL ? target.href : target.url,
          ),
          method: init?.method ?? 'GET',
          body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
        })
        if (init?.method === 'POST') return Response.json({ id })
        return new Response(null, { status: 406, headers: { 'content-type': 'application/json' } })
      },
    },
  })
  const denied = clientWriteOperations(db, async () => {
    throw new Error('Access revoked')
  })
  await expect(denied.create(grant, input)).rejects.toThrow('Access revoked')
  expect(calls).toHaveLength(0)
  const db2 = createClient('https://fixture.supabase.co', 'synthetic-key', {
    auth: { persistSession: false },
    global: {
      fetch: async (target, init) => {
        calls.push({
          url: new URL(
            typeof target === 'string' ? target : target instanceof URL ? target.href : target.url,
          ),
          method: init?.method ?? 'GET',
          body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
        })
        return Response.json(init?.method === 'POST' ? { id } : null)
      },
    },
  })
  const access = vi.fn(async () => {})
  const writes = clientWriteOperations(db2, access)
  expect(await writes.create(grant, input)).toMatchObject({ clientId: id })
  expect(calls[0]?.url.searchParams.get('tenant_id')).toBe(`eq.${grant.companyId}`)
  expect(calls[1]?.body).toMatchObject({ id, tenant_id: grant.companyId, name: input.name })
  expect(access).toHaveBeenCalledWith(grant)
  await expect(writes.create(grant, { ...input, email: 'invalid' })).rejects.toThrow(
    'Invalid client identifiers',
  )
})
