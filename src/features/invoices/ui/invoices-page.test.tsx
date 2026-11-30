import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { InvoicesPage } from './invoices-page'

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  rows: [] as Array<() => void>,
  search: { q: 'F-2026-003' } as Record<string, string>,
  invoices: [
    {
      id: 'invoice-3',
      number: 'F-2026-003',
      concept: 'Reparación',
      clientId: 'client-1',
      clientName: 'Cliente',
      estimateId: null,
      estimateNumber: '',
      contractPeriodId: null,
      issuedAt: '2026-01-01',
      dueDate: '2026-01-01',
      status: 'issued',
      totalCents: 23141,
      paidCents: 0,
    },
  ],
}))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, className }: { children: ReactNode; className?: string }) => (
    <a href="/facturas" className={className}>
      {children}
    </a>
  ),
  useNavigate: () => mocks.navigate,
  useSearch: () => mocks.search,
}))
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey: unknown[] }) =>
    queryKey[0] === 'invoice-list'
      ? queryKey[2] === 'filtered-total'
        ? { data: 30000, isPending: false, isError: false }
        : {
            data: { items: mocks.invoices, count: mocks.search.desde ? 2 : 1 },
            isPending: false,
            isError: false,
          }
      : queryKey[0] === 'invoice-list-count'
        ? { data: 2, isPending: false, isError: false }
        : { data: { pendingCents: 23141, overdueCents: 0 }, isPending: false, isError: false },
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}))
vi.mock('@/shared/ui/navigable-table-row', () => ({
  NavigableTableRow: ({ children, onOpen }: { children: ReactNode; onOpen: () => void }) => {
    mocks.rows.push(onOpen)
    return <tr>{children}</tr>
  },
}))
vi.mock('@/features/auth', () => ({
  can: () => true,
  useSession: () => ({ role: 'admin', tenantId: 'tenant' }),
}))
vi.mock('@/shared/store/store', () => ({
  refreshStore: vi.fn(),
  useTenantData: () => ({
    invoices: [
      {
        id: 'invoice-3',
        number: 'F-2026-003',
        concept: 'Reparación',
        clientId: 'client-1',
        estimateId: null,
        contractPeriodId: null,
        issuedAt: '2026-01-01',
        dueDate: '2027-02-01',
        status: 'issued',
        totalCents: 23141,
        paidCents: 0,
      },
      {
        id: 'invoice-2',
        number: 'F-2026-002',
        concept: 'Otro trabajo',
        clientId: 'client-1',
        estimateId: null,
        contractPeriodId: null,
        issuedAt: '2026-04-01',
        dueDate: '2027-02-01',
        status: 'issued',
        totalCents: 10000,
        paidCents: 0,
      },
    ],
    tenant: { id: 'tenant' },
    clients: [{ id: 'client-1', name: 'Cliente' }],
  }),
}))
vi.mock('@/shared/ui/use-pagination', () => ({
  useServerPagination: () => ({
    page: 1,
    pageSize: 10,
    total: 1,
    setTotal: vi.fn(),
    pageItems: [],
  }),
  TablePagination: () => null,
}))

describe('lista de facturas emitidas', () => {
  it('abre la factura correspondiente desde la fila', () => {
    mocks.rows = []
    mocks.navigate.mockClear()
    renderToStaticMarkup(<InvoicesPage />)
    mocks.rows[0]?.()
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/facturas/$invoiceId',
      params: { invoiceId: 'invoice-3' },
    })
  })
  it('muestra la factura filtrada tanto en tarjetas como en la tabla de escritorio', () => {
    const html = renderToStaticMarkup(<InvoicesPage />)
    expect(html).toContain('1 factura')
    expect(html).toContain('F-2026-003')
    expect(html).not.toContain('F-2026-002')
    expect(html).toContain('aria-label="Buscar facturas"')
    expect(html).toContain('Seguimiento de cobros')
    expect(html).toContain('xl:hidden')
    expect(html).toMatch(/data-slot="table-container" class="[^"]*max-xl:hidden/)
    expect(html).not.toMatch(/data-slot="table-container" class="[^"]*\shidden(?:\s|")/)
  })

  it('filtra por emisión, no por vencimiento, y calcula el total de las coincidencias', () => {
    mocks.search = { desde: '2026-01-01', hasta: '2026-03-31', cobro: 'pendientes' }
    try {
      const html = renderToStaticMarkup(<InvoicesPage />)
      expect(html).toContain('F-2026-003')
      expect(html).not.toContain('F-2026-002')
      expect(html).toContain('2 facturas')
      expect(html).toContain('Saldo pendiente filtrado')
      expect(html).toContain('300,00')
      expect(html).not.toContain('Importe en esta página')
      expect(html).toContain('Emisión: del 2026-01-01 al 2026-03-31')
    } finally {
      mocks.search = { q: 'F-2026-003' }
    }
  })

  it('mantiene el concepto y el importe compactos en las tarjetas a cualquier ancho', () => {
    const html = renderToStaticMarkup(<InvoicesPage />)
    const cards = html.match(/<ul class="space-y-2 xl:hidden">([\s\S]*?)<\/ul>/)?.[1]
    expect(cards).toMatch(/<a[^>]+class="[^"]*text-sm[^"]*"[^>]*>Reparación<\/a>/)
    const amountClasses = cards?.match(/<p class="([^"]+)">[^<]*€<\/p>/)?.[1]?.split(' ')
    expect(amountClasses).toEqual(
      expect.arrayContaining(['text-sm', 'font-medium', 'tabular-nums', 'whitespace-nowrap']),
    )
    expect(cards).not.toMatch(/text-xl|md:text-base|font-semibold/)
  })
})
