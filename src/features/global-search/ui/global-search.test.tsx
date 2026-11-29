import type { ComponentProps, ReactNode } from 'react'
import type * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { rememberSection } from '../application/recent-sections'
import type { SearchItem } from '../domain/search'
import { GlobalSearch, type SearchMode } from './global-search'

const mocks = vi.hoisted(() => ({
  states: [] as unknown[],
  cursor: 0,
  mode: null as SearchMode,
  navigate: vi.fn(),
  retry: vi.fn(),
  presses: new Map<string, () => void>(),
  input: {} as ComponentProps<'input'>,
  items: [] as SearchItem[],
  loading: false,
  failed: false,
}))
vi.mock('react', async (load) => ({
  ...(await load<typeof React>()),
  useState: (initial: unknown) => {
    const index = mocks.cursor++
    if (!(index in mocks.states)) mocks.states[index] = initial
    return [
      mocks.states[index],
      (value: unknown) => {
        mocks.states[index] = typeof value === 'function' ? value(mocks.states[index]) : value
      },
    ]
  },
}))
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mocks.navigate,
  useRouterState: () => '/clientes',
}))
vi.mock('../application/use-search-results', () => ({
  useSearchResults: () => ({
    items: mocks.items,
    loading: mocks.loading,
    failed: mocks.failed,
    retry: mocks.retry,
  }),
}))
vi.mock('@doscientos/ui', () => ({
  Button: ({
    children,
    onPress,
    'aria-label': label,
  }: {
    children: ReactNode
    onPress: () => void
    'aria-label'?: string
  }) => {
    mocks.presses.set(label ?? (typeof children === 'string' ? children : ''), onPress)
    return <button aria-label={label}>{children}</button>
  },
  Dialog: ({ children }: { children: ReactNode }) => <>{children}</>,
  DialogContent: ({ children, overlaySlot }: { children: ReactNode; overlaySlot: string }) => (
    <section data-slot={overlaySlot}>{children}</section>
  ),
  DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
  Input: (props: ComponentProps<'input'>) => {
    mocks.input = props
    return <input {...props} />
  },
  Kbd: ({ children }: { children: ReactNode }) => <kbd>{children}</kbd>,
}))

const navigation: SearchItem[] = [
  {
    id: 'page:/clientes',
    title: 'Clientes',
    category: 'Navegación',
    shortcut: 'g c',
    target: { to: '/clientes' },
  },
  {
    id: 'page:/trabajos',
    title: 'Planificación',
    category: 'Navegación',
    target: { to: '/trabajos' },
  },
]
function render(navigationOnly = false, recentScope?: string) {
  mocks.cursor = 0
  return renderToStaticMarkup(
    <GlobalSearch
      navigation={navigation}
      navigationOnly={navigationOnly}
      recentScope={recentScope}
      mode={mocks.mode}
      onModeChange={(mode) => {
        mocks.mode = mode
      }}
    />,
  )
}
function open() {
  render()
  mocks.presses.get('Búsqueda global')?.()
  return render()
}
function key(key: string, isComposing = false) {
  const event = { key, nativeEvent: { isComposing }, preventDefault: vi.fn() }
  mocks.input.onKeyDown?.(event as unknown as React.KeyboardEvent<HTMLInputElement>)
  return event
}
beforeEach(() => {
  vi.clearAllMocks()
  mocks.states = []
  mocks.mode = null
  mocks.presses.clear()
  mocks.items = navigation
  mocks.loading = false
  mocks.failed = false
})

describe('global command palette', () => {
  it('opens on demand, links the combobox to its options and navigates using arrows and Enter', () => {
    expect(render()).not.toContain('role="combobox"')
    const html = open()
    expect(html).toContain(`id="${mocks.input['aria-controls']}"`)
    expect(html).toContain(`id="${mocks.input['aria-activedescendant']}"`)
    expect(mocks.input.autoFocus).toBe(true)
    expect(key('ArrowUp').preventDefault).toHaveBeenCalledOnce()
    render()
    key('Enter')
    expect(mocks.navigate).toHaveBeenCalledWith({ to: '/trabajos' })
    expect(render()).not.toContain('role="combobox"')
  })

  it('wraps downwards, ignores composition and tolerates an empty result set', () => {
    open()
    key('ArrowDown')
    render()
    key('ArrowDown')
    render()
    expect(key('Enter', true).preventDefault).not.toHaveBeenCalled()
    expect(mocks.navigate).not.toHaveBeenCalled()
    key('Enter')
    expect(mocks.navigate).toHaveBeenCalledWith({ to: '/clientes' })
    mocks.items = []
    expect(open()).toContain('No hay coincidencias')
    key('ArrowDown')
    render()
    key('Enter')
    expect(mocks.navigate).toHaveBeenCalledOnce()
    expect(mocks.input['aria-activedescendant']).toBeUndefined()
  })

  it('keeps available results visible on partial failure and exposes retry and loading', () => {
    mocks.failed = true
    expect(open()).toContain('Algunos recursos no se han podido consultar')
    expect(render()).toContain('Clientes')
    mocks.presses.get('Reintentar')?.()
    expect(mocks.retry).toHaveBeenCalledOnce()
    mocks.loading = true
    expect(render()).toContain('Buscando…')
  })

  it('shows only supplied navigation shortcuts in its help', () => {
    const trigger = render()
    expect(trigger).toContain('</button><button aria-label="Atajos de teclado">')
    mocks.presses.get('Atajos de teclado')?.()
    const html = render()
    expect(html).toContain('<kbd>g c</kbd>')
    expect(html).not.toContain('<kbd>g f</kbd>')
    expect(html).not.toContain('role="combobox"')
    mocks.presses.get('Abrir búsqueda')?.()
    expect(render()).toContain('role="combobox"')
  })

  it('describes section-only search accurately for workers', () => {
    const trigger = render(true)
    expect(trigger).toContain('Buscar una sección…')
    mocks.presses.get('Búsqueda global')?.()
    const html = render(true)
    expect(html).toContain('placeholder="Buscar una sección…"')
    expect(html).not.toContain('Clientes, presupuestos, facturas, personas…')
  })

  it('opens mobile navigation without forcing the keyboard and closes after selection', () => {
    mocks.mode = 'mobile'
    const html = render()
    expect(html).toContain('data-slot="global-search-overlay"')
    expect(html).toContain('Clientes')
    expect(mocks.input.autoFocus).toBe(false)
    key('Enter')
    expect(mocks.navigate).toHaveBeenCalledWith({ to: '/clientes' })
    expect(mocks.mode).toBeNull()
  })

  it('puts authorized recents first in mobile and keyboard search, never retaining record results', () => {
    const storage = new Map<string, string>()
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => storage.get(key),
      setItem: (key: string, value: string) => storage.set(key, value),
    })
    try {
      rememberSection('company-a', 'page:/facturas')
      rememberSection('company-a', 'page:/trabajos')
      mocks.mode = 'mobile'
      const html = render(false, 'company-a')
      expect(html).toContain('Secciones recientes primero')
      expect(html).not.toContain('Facturas')
      expect(mocks.input['aria-activedescendant']).toMatch(/page:\/trabajos$/)
      key('Enter')
      expect(mocks.navigate).toHaveBeenCalledWith({ to: '/trabajos' })

      mocks.mode = 'search'
      expect(render(false, 'company-b')).not.toContain('Secciones recientes primero')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
