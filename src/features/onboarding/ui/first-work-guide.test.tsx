import type * as ReactQuery from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FirstWorkGuide } from './first-work-guide'

const mocks = vi.hoisted(() => ({ staffEnabled: true }))

vi.mock('@doscientos/ui', () => ({
  Button: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
}))
vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<typeof ReactQuery>()),
  useQuery: () => ({ data: mocks.staffEnabled, isPending: false }),
}))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, search }: { children: React.ReactNode; to: string; search?: object }) => (
    <a href={to + (search ? `?${new URLSearchParams(search as Record<string, string>)}` : '')}>
      {children}
    </a>
  ),
}))

describe('first work guide', () => {
  afterEach(() => vi.unstubAllGlobals())

  beforeEach(() => {
    mocks.staffEnabled = true
  })

  it('links to client import, team invitations and the planning agenda', () => {
    const html = renderToStaticMarkup(<FirstWorkGuide tenantId="company" userId="user" />)
    expect(html).toContain('Pon tu primer trabajo en marcha')
    expect(html).toContain('href="/clientes"')
    expect(html).toContain('href="/trabajadores"')
    expect(html).toContain('href="/trabajos?tab=planificacion"')
    expect(html).toContain('Omitir por ahora')
  })

  it('sends companies without team access to plan settings instead of a gated page', () => {
    mocks.staffEnabled = false
    const html = renderToStaticMarkup(<FirstWorkGuide tenantId="company" userId="user" />)
    expect(html).toContain('href="/ajustes?tab=plan"')
    expect(html).not.toContain('href="/trabajadores"')
  })

  it('offers a way to resume a dismissed guide', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => JSON.stringify({ version: 1, dismissed: true, completedSteps: ['clients'] }),
        setItem: vi.fn(),
      },
    })
    const html = renderToStaticMarkup(<FirstWorkGuide tenantId="company" userId="user" />)
    expect(html).toContain('Retomar primeros pasos')
    expect(html).not.toContain('Importar o crear clientes')
  })
})
