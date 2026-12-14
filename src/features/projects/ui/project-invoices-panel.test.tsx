import type { ReactNode } from 'react'
import type * as ReactModule from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ProjectInvoicesPanel } from './project-invoices-panel'

const state = vi.hoisted(() => ({
  session: null as null | { tenantId: string; role: 'user' | 'admin' },
  tab: 'issued' as 'issued' | 'draft',
  query: vi.fn(),
}))

vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof ReactModule>()
  return {
    ...react,
    useState: (initial: unknown) => react.useState(initial === 'issued' ? state.tab : initial),
  }
})
vi.mock('@/features/auth', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useSession: () => state.session,
}))
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useQuery: state.query,
}))
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Link: ({
    to,
    params,
    search,
    children,
  }: {
    to: string
    params?: Record<string, string>
    search?: Record<string, string>
    children: ReactNode
  }) => (
    <a
      href={
        to.replace('/' + String.fromCharCode(36) + 'invoiceId', '/' + (params?.invoiceId ?? '')) +
        (search ? '?' + new URLSearchParams(search).toString() : '')
      }
    >
      {children}
    </a>
  ),
}))

const scope = { tenantId: 'demo', estimateId: 'project', workOrderId: 'work', contractId: null }
const render = () => renderToStaticMarkup(<ProjectInvoicesPanel scope={scope} />)

beforeEach(() => {
  state.session = { tenantId: scope.tenantId, role: 'admin' }
  state.tab = 'issued'
  state.query.mockReset()
  state.query.mockImplementation(({ queryKey }) => ({
    data: {
      items: queryKey.includes('draft')
        ? [
            {
              id: 'm',
              source: 'milestone',
              concept: 'Anticipo',
              created_at: '2026-12-14T08:00:00Z',
              total_cents: 500,
              due_date: '2026-12-20',
            },
            {
              id: 'e',
              source: 'work_extra',
              concept: 'Revisión',
              created_at: '2026-12-14T08:00:00Z',
              total_cents: 500,
              due_date: null,
            },
            {
              id: 'p',
              source: 'contract_period',
              concept: 'Cuota',
              created_at: '2026-12-14T08:00:00Z',
              total_cents: 800,
              due_date: '2026-12-20',
            },
          ]
        : [
            {
              id: 'unpaid',
              number: 'F-1',
              issued_at: '2026-12-14',
              settlement_status: 'issued',
              total_cents: 500,
              outstanding_cents: 500,
            },
            {
              id: 'partial',
              number: 'F-4',
              issued_at: '2026-12-14',
              settlement_status: 'issued',
              total_cents: 500,
              outstanding_cents: 200,
            },
            {
              id: 'paid',
              number: 'F-2',
              issued_at: '2026-12-14',
              settlement_status: 'paid',
              total_cents: 700,
              outstanding_cents: 0,
            },
            {
              id: 'credit',
              number: 'F-3',
              issued_at: '2026-12-14',
              settlement_status: 'issued',
              total_cents: -100,
              outstanding_cents: 0,
            },
          ],
      hasMore: false,
    },
  }))
})

describe('ProjectInvoicesPanel', () => {
  it('does not even run queries without invoice permission in the exact tenant', () => {
    for (const session of [
      null,
      { tenantId: 'other', role: 'admin' },
      { tenantId: 'demo', role: 'user' },
    ] as const) {
      state.session = session
      expect(render()).toBe('')
    }
    expect(state.query).not.toHaveBeenCalled()
  })

  it('links numbers to their exact invoice and offers collection only on positive outstanding amounts', () => {
    const html = render()
    expect(html).toContain('href="/facturas/unpaid"')
    expect(html).toContain('href="/facturas/unpaid?seccion=cobros"')
    expect(html).toContain('Cobro parcial')
    expect(html).toContain('/facturas/partial?seccion=cobros')
    expect(html).not.toContain('/facturas/paid?seccion=cobros')
    expect(html).not.toContain('/facturas/credit?seccion=cobros')
  })

  it('routes each draft to the correct existing review by source and ID', () => {
    state.tab = 'draft'
    const html = render()
    expect(html).toContain('tab=borradores&amp;fuente=milestone&amp;borrador=m">Emitir factura')
    expect(html).toContain('tab=borradores&amp;fuente=work_extra&amp;borrador=e">Revisar borrador')
    expect(html).toContain(
      'tab=borradores&amp;fuente=contract_period&amp;borrador=p">Emitir factura',
    )
  })

  it('distinguishes loading, retryable failure and empty states', () => {
    state.query.mockReturnValue({ isPending: true })
    expect(render()).toContain('Cargando facturas.')
    state.query.mockReturnValue({ isError: true })
    expect(render()).toContain('Reintentar')
    state.query.mockReturnValue({ data: { items: [], hasMore: false } })
    expect(render()).toContain('Todavía no hay facturas emitidas.')
  })
})
