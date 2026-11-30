import type * as UI from '@doscientos/ui'
import type { ComponentProps, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { can } from '@/features/auth/domain/permissions'
import type { Estimate, Invoice } from '@/shared/domain/types'

import { EstimatePaymentMilestones } from './estimate-payment-milestones'

const state = vi.hoisted(() => ({
  role: 'admin',
  drafts: [] as string[] | undefined,
  invoices: [] as Invoice[],
  draftClick: null as (() => void) | null,
  queryEnabled: false as boolean | undefined,
  create: vi.fn(),
  setQueryData: vi.fn(),
  invalidateQueries: vi.fn(),
}))

vi.mock('@doscientos/ui', async (original) => {
  const ui = await original<typeof UI>()
  return {
    ...ui,
    Button: ({ children, onPress, ...props }: ComponentProps<typeof ui.Button>) => {
      if (children === 'Crear borrador de factura') state.draftClick = () => onPress?.({} as never)
      return (
        <ui.Button {...props} {...(onPress ? { onPress } : {})}>
          {children}
        </ui.Button>
      )
    },
    toast: { success: vi.fn(), error: vi.fn() },
  }
})

vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ enabled }: { enabled: boolean }) => {
    state.queryEnabled = enabled
    return { data: state.drafts, isPending: state.drafts === undefined }
  },
  useQueryClient: () => ({
    setQueryData: state.setQueryData,
    invalidateQueries: state.invalidateQueries,
  }),
}))
vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    search,
    params,
  }: {
    children: ReactNode
    search: unknown
    params: unknown
  }) => (
    <a href="/facturas" data-search={JSON.stringify(search)} data-params={JSON.stringify(params)}>
      {children}
    </a>
  ),
}))
vi.mock('@/features/auth', () => ({ useSession: () => ({ role: state.role }), can }))
vi.mock('@/shared/store/store', () => ({ useTenantData: () => ({ invoices: state.invoices }) }))
vi.mock('@/features/invoices/application/invoice-draft-actions', () => ({
  createMilestoneInvoiceDraft: state.create,
  invoiceDraftsQueryKey: () => ['invoice-milestone-drafts'],
  listOpenMilestoneDraftsForEstimate: vi.fn(),
}))

const snapshot = {
  id: 'estimate-1',
  tenantId: 'tenant-1',
  status: 'sent',
  conversionDestination: 'work',
  discountType: 'none',
  discountValue: 0,
  vatRate: 21,
  milestones: [{ id: 'first', label: 'Inicio', percent: 100 }],
  lines: [{ id: 'line-1', kind: 'labor', quantity: 1, unitPriceCents: 10_000, discountPercent: 0 }],
} as Estimate

function render(accepted: boolean) {
  return renderToStaticMarkup(
    <EstimatePaymentMilestones estimate={snapshot} ledger={[]} readOnly accepted={accepted} />,
  )
}

describe('siguiente acción de facturación por hito', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.drafts = []
    state.invoices = []
    state.role = 'admin'
    state.draftClick = null
  })

  it('utiliza la aceptación en vivo, no el estado enviado de la copia publicada', async () => {
    expect(render(false)).not.toContain('Crear borrador de factura')
    expect(state.queryEnabled).toBe(false)
    expect(render(true)).toContain('Crear borrador de factura')
    expect(state.queryEnabled).toBe(true)
    expect(state.create).not.toHaveBeenCalled()
    state.create.mockResolvedValue('draft')
    state.draftClick?.()
    await vi.waitFor(() => expect(state.setQueryData).toHaveBeenCalledOnce())
    expect(state.create).toHaveBeenCalledExactlyOnceWith({
      tenantId: 'tenant-1',
      estimateId: 'estimate-1',
      milestoneId: 'first',
    })
  })

  it('muestra solo la acción correspondiente al borrador existente o a la factura emitida', () => {
    state.drafts = ['first']
    const draft = render(true)
    expect(draft).toContain('Ver en borradores')
    expect(draft).not.toContain('Crear borrador de factura')
    state.invoices = [
      { id: 'invoice-1', number: 'F-1', estimateId: 'estimate-1', milestoneId: 'first' } as Invoice,
    ]
    const issued = render(true)
    expect(issued).toContain('Ver factura F-1')
    expect(issued).not.toContain('Ver en borradores')
  })

  it('no ofrece crear cuando falta permiso o aún se desconoce si existe borrador', () => {
    state.role = 'user'
    expect(render(true)).not.toContain('Crear borrador de factura')
    expect(state.queryEnabled).toBe(false)
    state.role = 'admin'
    state.drafts = undefined
    const pending = render(true)
    expect(pending).toContain('Comprobando borradores')
    expect(pending).not.toContain('Crear borrador de factura')
  })
})
