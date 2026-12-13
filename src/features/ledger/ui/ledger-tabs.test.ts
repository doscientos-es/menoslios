import { describe, expect, it } from 'vitest'

import { validateLedgerSearch } from './ledger-tabs'

describe('contabilidad tabs', () => {
  it.each([
    'resumen',
    'ingresos',
    'gastos',
    'apuntes',
    'iva',
    'calendario',
    'proyectos',
    'recibidas',
  ])(
    'supports direct links to %s',
    (tab) => {
      expect(validateLedgerSearch({ tab })).toEqual({ tab })
    },
  )

  it('keeps only a valid project ID on the projects tab', () => {
    const project = '00000000-0000-4000-8000-000000000001'
    expect(validateLedgerSearch({ tab: 'proyectos', project })).toEqual({
      tab: 'proyectos',
      project,
    })
    expect(validateLedgerSearch({ tab: 'proyectos', project: 'invalid' })).toEqual({
      tab: 'proyectos',
    })
    expect(validateLedgerSearch({ tab: 'apuntes', project })).toEqual({ tab: 'apuntes' })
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
