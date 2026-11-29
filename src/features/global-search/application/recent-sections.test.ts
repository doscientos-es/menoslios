import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SearchItem } from '../domain/search'
import {
  currentSectionId,
  prioritizeRecentSections,
  readRecentSectionIds,
  recentSectionScope,
  rememberSection,
} from './recent-sections'

const navigation: SearchItem[] = [
  { id: 'page:/clientes', title: 'Clientes', category: 'Navegación', target: { to: '/clientes' } },
  {
    id: 'action:client',
    title: 'Nuevo cliente',
    category: 'Acciones',
    target: { to: '/clientes/nuevo' },
  },
  { id: 'page:/trabajos', title: 'Trabajos', category: 'Navegación', target: { to: '/trabajos' } },
]

let storage: Map<string, string>
beforeEach(() => {
  storage = new Map()
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => storage.get(key),
    setItem: (key: string, value: string) => storage.set(key, value),
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('recent search sections', () => {
  it('records exact section routes, never resource IDs, search terms or creation actions', () => {
    expect(currentSectionId(navigation, '/clientes/')).toBe('page:/clientes')
    expect(currentSectionId(navigation, '/clientes/cliente-ficticio')).toBeUndefined()
    expect(currentSectionId(navigation, '/clientes/nuevo')).toBeUndefined()
    rememberSection('a', 'client:registro-ficticio')
    rememberSection('a', currentSectionId(navigation, '/clientes/'))
    expect([...storage.values()]).toEqual(['["page:/clientes"]'])
  })

  it('keeps the last five unique IDs isolated by company, user and role', () => {
    const session = { tenantId: 'a', userId: 'one', role: 'admin' }
    const scope = recentSectionScope(session)
    for (const key of ['a', 'b', 'c', 'd', 'e', 'f', 'b']) rememberSection(scope, 'page:/' + key)
    expect(readRecentSectionIds(scope)).toEqual([
      'page:/b',
      'page:/f',
      'page:/e',
      'page:/d',
      'page:/c',
    ])
    for (const override of [{ tenantId: 'b' }, { userId: 'two' }, { role: 'user' }])
      expect(readRecentSectionIds(recentSectionScope({ ...session, ...override }))).toEqual([])
    expect(recentSectionScope({ ...session, tenantId: '' })).toBeUndefined()
  })

  it('shows only currently authorized sections, keeping the other options', () => {
    const result = prioritizeRecentSections(navigation, [
      'page:/facturas',
      'page:/trabajos',
      'action:client',
    ])
    expect(result.items.map((item) => item.id)).toEqual([
      'page:/trabajos',
      'page:/clientes',
      'action:client',
    ])
    expect([...result.recentIds]).toEqual(['page:/trabajos'])
  })

  it('tolerates corrupt, unavailable and blocked session storage', () => {
    rememberSection('a', 'page:/clientes')
    for (const key of storage.keys()) storage.set(key, 'malformed')
    expect(readRecentSectionIds('a')).toEqual([])
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    })
    expect(readRecentSectionIds('a')).toEqual([])
    expect(() => rememberSection('a', 'page:/clientes')).not.toThrow()
  })
})
