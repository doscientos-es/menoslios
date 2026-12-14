import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'

import { createSupabaseRepository } from './supabase-repository'

/**
 * Baseline for improvement 20: the office start-up downloads every document of the company.
 * These numbers are the cost to beat. If a change makes them grow slower than the history,
 * update the expectations on purpose, not by accident.
 */
async function measure(documents: number) {
  const rows = (prefix: string) =>
    Array.from({ length: documents }, (_, i) => ({
      id: `${prefix}-${String(i).padStart(6, '0')}`,
      tenant_id: 'tenant-1',
    }))
  const tables: Record<string, Record<string, unknown>[]> = {
    tenants: [{ id: 'tenant-1' }],
    clients: [],
    catalog_items: [],
    estimates: rows('estimate'),
    ledger_entries: rows('ledger'),
    invoices: rows('invoice'),
  }
  let requests = 0
  let fetchedRows = 0
  const supabase = {
    from: (table: string) => ({
      select: () => ({
        order: () => ({
          range: async (from: number, to: number) => {
            requests++
            const page = tables[table]?.slice(from, to + 1) ?? []
            fetchedRows += page.length
            return { data: page, error: null }
          },
        }),
      }),
    }),
  } as unknown as SupabaseClient
  await createSupabaseRepository(supabase).load()
  return { requests, fetchedRows }
}

describe('coste de arranque de la oficina', () => {
  it('descarga todo el histórico: las filas crecen exactamente con el número de documentos', async () => {
    const small = await measure(100)
    const large = await measure(1000)
    // Three growing collections (estimates, ledger entries, invoices) are read in full.
    expect(small.fetchedRows).toBe(1 + 3 * 100)
    expect(large.fetchedRows).toBe(1 + 3 * 1000)
  })

  it('pide páginas de 500 filas, más una petición final vacía por colección', async () => {
    const { requests } = await measure(1000)
    // Every read ends on an empty page: tenants 2 (one row + empty), clients 1, catalog 1,
    // and 1000 rows = 2 full pages + 1 empty page for each of the three large collections.
    expect(requests).toBe(2 + 1 + 1 + 3 * 3)
  })
})
