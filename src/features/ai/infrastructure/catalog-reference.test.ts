import { createClient } from '@supabase/supabase-js'
import { expect, it, vi } from 'vitest'

import { loadCatalogReferenceRecord, saveCatalogReference } from './catalog-reference'

const item = { id: 'item', sku: 'ML-123', name: 'Tubo', version: '2026-11-30T12:00:00Z' }

function requestUrl(value: RequestInfo | URL | undefined) {
  if (!value) throw new Error('No request was captured')
  return new URL(typeof value === 'string' || value instanceof URL ? value : value.url)
}

function database(body: unknown, status = 200) {
  const fetcher = vi.fn(
    async (_url: string | URL | Request, _init?: RequestInit) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
  )
  const client = createClient('https://db.example.invalid', 'synthetic-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetcher },
  })
  return { client, fetcher }
}

it('reads the reviewed version from exactly the active tenant and chosen item', async () => {
  const db = database([{ id: item.id, sku: item.sku, name: item.name, updated_at: item.version }])
  expect(await loadCatalogReferenceRecord(db.client, 'tenant', item.id)).toEqual(item)
  const url = requestUrl(db.fetcher.mock.calls[0]?.[0])
  expect(url.searchParams.get('tenant_id')).toBe('eq.tenant')
  expect(url.searchParams.get('id')).toBe('eq.item')
})

it('changes only the reference, keeping tenant and reviewed version filters', async () => {
  const db = database([{ id: item.id }])
  await saveCatalogReference(db.client, 'tenant', item, ' MAT-42 ')
  const [input, init] = db.fetcher.mock.calls[0] ?? []
  const url = requestUrl(input)
  expect(url.searchParams.get('tenant_id')).toBe('eq.tenant')
  expect(url.searchParams.get('id')).toBe('eq.item')
  expect(url.searchParams.get('updated_at')).toBe(`eq.${item.version}`)
  expect(init?.method).toBe('PATCH')
  if (typeof init?.body !== 'string') throw new Error('Expected JSON body')
  expect(JSON.parse(init.body)).toEqual({ sku: 'MAT-42' })
})

it('reports collisions and stale writes, and never requests a blank change', async () => {
  const collision = database({ code: '23505', message: 'unique' }, 409)
  const stale = database([])
  await expect(saveCatalogReference(collision.client, 'tenant', item, 'A')).rejects.toThrow(
    'ya está en uso',
  )
  await expect(saveCatalogReference(stale.client, 'tenant', item, 'A')).rejects.toThrow(
    'ha cambiado',
  )
  const blank = database([])
  await expect(saveCatalogReference(blank.client, 'tenant', item, '   ')).rejects.toThrow(
    'referencia válida',
  )
  expect(blank.fetcher).not.toHaveBeenCalled()
})
