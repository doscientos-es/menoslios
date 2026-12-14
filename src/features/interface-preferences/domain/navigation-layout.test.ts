import { describe, expect, it } from 'vitest'

import {
  chooseShortcut,
  defaultNavigationPreferences,
  moveNavigationItem,
  parseNavigationPreferences,
  reorderShortcuts,
  resolveNavigationLayout,
} from './navigation-layout'

const destination = (to: string) => ({ to, label: to })
const home = destination('/')
const clients = destination('/clientes')
const estimates = destination('/presupuestos')
const work = destination('/trabajos')
const invoices = destination('/facturas')
const ledger = destination('/contabilidad')
const groups = [
  { id: 'general', label: 'General', items: [home] },
  { id: 'sales', label: 'Ventas', items: [estimates, clients] },
  { id: 'finance', label: 'Finanzas', items: [invoices, ledger] },
]
const choices = groups.flatMap((group) => group.items)
const defaults = [home.to, clients.to, work.to, estimates.to]

describe('navigation layout', () => {
  it('cleans duplicate, malformed and excess values from stored settings', () => {
    expect(
      parseNavigationPreferences({
        mobile: [invoices.to, invoices.to, false, home.to, clients.to, estimates.to, work.to],
        desktopItems: [null, work.to, '/calendario', work.to],
        desktopGroups: 'invalid',
        desktopHidden: [invoices.to, invoices.to, 123],
        desktopFavorites: [home.to, home.to, null],
      }),
    ).toEqual({
      mobile: [invoices.to, home.to, clients.to, estimates.to],
      desktopGroups: [],
      desktopItems: ['/calendario'],
      desktopHidden: [invoices.to],
      desktopFavorites: [home.to],
    })
  })

  it('pins favorites in their own order, out of the groups, and lets Otros win', () => {
    const layout = resolveNavigationLayout(groups, choices, defaults, {
      ...defaultNavigationPreferences,
      desktopFavorites: [clients.to, home.to, invoices.to, '/missing'],
      desktopHidden: [invoices.to],
    })
    expect(layout.desktopFavorites).toEqual([clients, home])
    expect(layout.desktopHidden).toEqual([invoices])
    expect(layout.desktopVisible.map(({ id, items }) => [id, items])).toEqual([
      ['sales', [estimates]],
      ['finance', [ledger]],
    ])
  })

  it('uses defaults to fill slots and ignores unavailable links even when saved explicitly', () => {
    const layout = resolveNavigationLayout(groups, choices, defaults, {
      ...defaultNavigationPreferences,
      mobile: [work.to, ledger.to, ledger.to],
    })
    expect(layout.mobile).toEqual([ledger, home, clients, estimates])
  })

  it('moves permitted links to Otros without changing their order or mobile shortcuts', () => {
    const prefs = {
      ...defaultNavigationPreferences,
      desktopGroups: ['sales', 'finance'],
      desktopItems: [clients.to, estimates.to],
      desktopHidden: [estimates.to, invoices.to, ledger.to, '/missing'],
    }
    const hidden = resolveNavigationLayout(groups, choices, defaults, prefs)
    expect(hidden.desktopHidden).toEqual([estimates, invoices, ledger])
    expect(hidden.desktopVisible.map(({ id, items }) => [id, items])).toEqual([
      ['sales', [clients]],
      ['general', [home]],
    ])
    expect(hidden.mobile).toContain(estimates)
    expect(hidden.desktop[0]?.items).toEqual([clients, estimates])

    const restored = resolveNavigationLayout(groups, choices, defaults, {
      ...prefs,
      desktopHidden: [invoices.to, ledger.to],
    })
    expect(restored.desktopVisible[0]?.items).toEqual([clients, estimates])
  })

  it('swaps existing shortcuts or replaces a slot without altering the original row', () => {
    expect(chooseShortcut(defaults, 1, estimates.to)).toEqual([
      home.to,
      estimates.to,
      work.to,
      clients.to,
    ])
    expect(chooseShortcut(defaults, 1, ledger.to)).toEqual([
      home.to,
      ledger.to,
      work.to,
      estimates.to,
    ])
    expect(defaults[1]).toBe(clients.to)
  })

  it('moves a shortcut across slots by shifting the others without mutating the original order', () => {
    const moved = reorderShortcuts(defaults, home.to, 2)
    expect(moved).toEqual([clients.to, work.to, home.to, estimates.to])
    expect(reorderShortcuts(moved, home.to, 0)).toEqual(defaults)
    expect(defaults[0]).toBe(home.to)
  })

  it('ignores unknown routes, unchanged positions and drops outside the editable slots', () => {
    expect(reorderShortcuts(defaults, ledger.to, 0)).toBe(defaults)
    expect(reorderShortcuts(defaults, home.to, 0)).toBe(defaults)
    expect(reorderShortcuts(defaults, home.to, -1)).toBe(defaults)
    expect(reorderShortcuts(defaults, home.to, defaults.length)).toBe(defaults)
  })

  it('reorders desktop groups and their own items, leaving newly available sections in default order', () => {
    const layout = resolveNavigationLayout(groups, choices, defaults, {
      ...defaultNavigationPreferences,
      desktopGroups: ['finance', 'retired', 'general'],
      desktopItems: moveNavigationItem([invoices.to, ledger.to], 1, -1),
    })
    expect(layout.desktop.map((group) => group.id)).toEqual(['finance', 'general', 'sales'])
    expect(layout.desktop.map((group) => group.items)).toEqual([
      [ledger, invoices],
      [home],
      [estimates, clients],
    ])
  })
})
