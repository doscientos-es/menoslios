import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { WorkspacePageHeading } from '@/shared/ui/workspace-page-chrome'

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
      <WorkspacePageHeading
        title="Proyecto de climatización"
        breadcrumb={<ProjectBreadcrumb clientId="client-1" clientName="Instalaciones García" />}
      />,
    )

    expect(html).toContain('aria-label="Migas de pan"')
    expect(html).toContain(
      'href="/clientes/client-1"><span class="truncate">Instalaciones García</span></a>',
    )
    expect(html.match(/<nav/g)).toHaveLength(1)
    expect(html.match(/<h1>/g)).toHaveLength(1)
    expect(html.indexOf('</nav>')).toBeLessThan(html.indexOf('<h1>'))
    expect(html).toContain('href="/proyectos">Proyectos</a>')
    expect(html).not.toContain('Operaciones')
    expect(html).not.toContain('Volver a proyectos')
  })
})
