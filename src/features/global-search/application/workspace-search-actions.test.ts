import { describe, expect, it } from 'vitest'

import { searchItems } from '../domain/search'
import { workspaceSearchActions } from './workspace-search-actions'

describe('workspace search actions', () => {
  it('only exposes actions the current role may perform', () => {
    expect(
      workspaceSearchActions({
        canCreateClient: false,
        canCreateEstimate: false,
        canCreateLedgerEntry: false,
      }),
    ).toEqual([])
    const actions = workspaceSearchActions({
      canCreateClient: true,
      canCreateEstimate: true,
      canCreateLedgerEntry: false,
    })
    expect(actions.map(({ id }) => id)).toEqual(['action:estimate', 'action:client'])
    expect(searchItems(actions, 'oferta')[0]?.target.to).toBe('/presupuestos/nuevo')
    expect(actions[0]?.shortcut).toBe('g n')
  })

  it('opens the existing ledger form with the correct entry type', () => {
    const actions = workspaceSearchActions({
      canCreateClient: false,
      canCreateEstimate: false,
      canCreateLedgerEntry: true,
    })
    expect(searchItems(actions, 'coste')[0]?.target).toEqual({
      to: '/contabilidad',
      search: { tab: 'apuntes', nuevo: 'expense' },
    })
  })
})
