import { describe, expect, it } from 'vitest'

import { validateLedgerSearch } from './ledger-tabs'

describe('contabilidad tabs', () => {
  it.each(['resumen', 'apuntes', 'iva'])('retains the combined selection in %s', (tab) => {
    const filters = {
      tab,
      kind: 'expense',
      from: '2024-02-29',
      to: '2024-03-31',
      q: 'F-4',
      category: 'Equipo',
      counterparty: 'Taller',
      project: '00000000-0000-4000-8000-000000000001',
    }
    expect(validateLedgerSearch(filters)).toEqual(filters)
  })

  it('rejects impossible dates and invalid filter types without hiding reversed ranges', () => {
    expect(
      validateLedgerSearch({ from: '2025-02-29', to: 4, category: [], kind: 'other' }),
    ).toEqual({})
    const reversed = { from: '2026-03-02', to: '2026-03-01' }
    expect(validateLedgerSearch(reversed)).toEqual(reversed)
  })

  it.each(['resumen', 'ingresos', 'gastos', 'apuntes', 'iva', 'calendario', 'recibidas'])(
    'supports direct links to %s',
    (tab) => {
      expect(validateLedgerSearch({ tab })).toEqual({ tab })
    },
  )

  it('keeps a valid project filter on movements and migrates old project links', () => {
    const project = '00000000-0000-4000-8000-000000000001'
    expect(validateLedgerSearch({ tab: 'apuntes', project })).toEqual({
      tab: 'apuntes',
      project,
    })
    expect(validateLedgerSearch({ tab: 'proyectos', project })).toEqual({
      tab: 'apuntes',
      project,
    })
    expect(validateLedgerSearch({ tab: 'apuntes', project: 'invalid' })).toEqual({
      tab: 'apuntes',
    })
    expect(validateLedgerSearch({ tab: 'apuntes' })).toEqual({ tab: 'apuntes' })
  })

  it('ignores unknown tab values', () => {
    expect(validateLedgerSearch({ tab: 'desconocido' })).toEqual({})
  })

  it('preserves a bounded search when opening accounting results from global search', () => {
    expect(validateLedgerSearch({ tab: 'apuntes', q: '  Materiales  ' })).toEqual({
      tab: 'apuntes',
      q: 'Materiales',
    })
    expect(validateLedgerSearch({ q: 'x'.repeat(200) }).q).toHaveLength(120)
    expect(validateLedgerSearch({ q: ['invalid'] })).toEqual({})
    expect(validateLedgerSearch({ q: '   ' })).toEqual({})
  })
})

describe('ledger creation links', () => {
  it('opens the receipt form with project context and keeps it out of the manual expense flow', () => {
    const project = '00000000-0000-4000-8000-000000000001'
    expect(validateLedgerSearch({ tab: 'recibidas', nuevo: 'supplier', project })).toEqual({
      tab: 'recibidas',
      nuevo: 'supplier',
      project,
    })
    expect(validateLedgerSearch({ tab: 'apuntes', nuevo: 'supplier', project })).toEqual({
      tab: 'apuntes',
      project,
    })
    expect(validateLedgerSearch({ tab: 'recibidas', project })).toEqual({ tab: 'recibidas' })
  })

  it('only opens explicit supported forms on the entries tab', () => {
    expect(validateLedgerSearch({ tab: 'apuntes', nuevo: 'expense' }).nuevo).toBe('expense')
    expect(validateLedgerSearch({ tab: 'apuntes', nuevo: 'income' }).nuevo).toBe('income')
    expect(validateLedgerSearch({ tab: 'resumen', nuevo: 'expense' }).nuevo).toBeUndefined()
    expect(validateLedgerSearch({ tab: 'apuntes', nuevo: 'delete' }).nuevo).toBeUndefined()
    expect(
      validateLedgerSearch({ tab: 'apuntes', purchase: true, nuevo: 'expense' }).nuevo,
    ).toBeUndefined()
  })
})
