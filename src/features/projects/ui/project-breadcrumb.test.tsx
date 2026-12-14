import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { ProjectBreadcrumb } from './project-breadcrumb'

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    params,
  }: {
    children: ReactNode
    to: string
    params?: { clientId?: string }
  }) => (
    <a href={to === '/clientes/$clientId' ? `/clientes/${params?.clientId}` : to}>{children}</a>
  ),
}))

describe('ProjectBreadcrumb', () => {
  it('links from the client to projects in the requested hierarchy', () => {
    const html = renderToStaticMarkup(
      <ProjectBreadcrumb clientId="client-1" clientName="Instalaciones García" />,
    )

    expect(html).toContain('aria-label="Migas de pan"')
    expect(html).toContain('href="/clientes/client-1">Instalaciones García</a>')
    expect(html).toContain('href="/proyectos">Proyectos</a>')
    expect(html).not.toContain('Operaciones')
    expect(html).not.toContain('Volver a proyectos')
  })
})
