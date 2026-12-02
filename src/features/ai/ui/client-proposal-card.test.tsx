import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    params,
  }: {
    children: ReactNode
    to: string
    params?: Record<string, string>
  }) => <a href={to.replace('$clientId', params?.clientId ?? '')}>{children}</a>,
}))

import { ClientProposalCard } from './client-proposal-card'

const clientId = '53dc7a50-4448-487b-ad1b-2d27cfdb8a22'
const proposal = {
  name: 'Alberto',
  email: null,
  phone: '65535422',
  taxId: null,
  address: 'Calle Mayor 1',
}
const base = {
  proposal,
  savedClientId: null as string | null,
  undone: false,
  canWriteClients: true,
  canWriteEstimates: true,
  onNavigate: vi.fn(),
  onReview: vi.fn(),
  onUndo: vi.fn(),
}
const render = (props: Partial<typeof base> = {}) =>
  renderToStaticMarkup(<ClientProposalCard {...base} {...props} />)

describe('tarjeta de cliente de Lía', () => {
  it('antes de guardar muestra los datos y abre el formulario de revisión', () => {
    const html = render()
    expect(html).toContain('Nuevo cliente: Alberto')
    expect(html).toContain('65535422 · Calle Mayor 1')
    expect(html).toContain('Revisar formulario')
    expect(html).not.toContain('Deshacer')
  })

  it('desactiva la revisión sin permiso para crear clientes', () => {
    expect(render({ canWriteClients: false })).toContain('disabled')
  })

  it('tras guardar ofrece abrir, crear presupuesto y deshacer', () => {
    const html = render({ savedClientId: clientId })
    expect(html).toContain('Cliente creado: Alberto')
    expect(html).not.toContain('Calle Mayor 1')
    expect(html).toContain(`href="/clientes/${clientId}"`)
    expect(html).toContain('Crear presupuesto')
    expect(html).toContain('Deshacer')
  })

  it('oculta «Crear presupuesto» sin permiso de presupuestos', () => {
    const html = render({ savedClientId: clientId, canWriteEstimates: false })
    expect(html).not.toContain('Crear presupuesto')
    expect(html).toContain('Deshacer')
  })

  it('desactiva «Deshacer» sin permiso para modificar clientes', () => {
    const html = render({ savedClientId: clientId, canWriteClients: false })
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Deshacer/)
  })

  it('tras deshacer solo deja una nota, sin acciones', () => {
    const html = render({ savedClientId: clientId, undone: true })
    expect(html).toContain('Cliente deshecho.')
    expect(html).not.toContain('<a ')
    expect(html).not.toContain('<button')
  })
})
