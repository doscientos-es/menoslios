import type { ReactNode } from 'react'
import type * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { can } from '@/features/auth/domain/permissions'
import type { Estimate } from '@/shared/domain/types'
import type { SelectField } from '@/shared/ui/form'

const draft: Estimate = {
  id: 'draft',
  tenantId: 'tenant',
  number: 'P-1',
  title: 'Limpieza',
  clientId: 'client',
  status: 'draft',
  lines: [],
  vatRate: 21,
  discountType: 'none',
  discountValue: 0,
  milestones: [],
  clauses: '',
  validUntil: '2026-12-01',
  createdAt: '2026-11-01',
}
const sent = { ...draft, id: 'sent', number: 'P-2', status: 'sent' } as Estimate
const mocks = vi.hoisted(() => ({
  role: 'admin' as 'admin' | 'user',
  target: null as Estimate | null,
  stateIndex: 0,
  setTarget: vi.fn(),
  navigate: vi.fn(),
  remove: vi.fn(),
  error: vi.fn(),
  clientId: '',
  format: 'sections' as 'sections' | 'table',
  selectLabels: [] as string[],
  clientPicker: null as Pick<
    Parameters<typeof SelectField>[0],
    'value' | 'options' | 'searchable' | 'placeholder' | 'emptyMessage' | 'onChange'
  > | null,
  picker: null as {
    value: 'sections' | 'table'
    onChange: (value: 'sections' | 'table') => void
  } | null,
  form: null as { onSubmit: () => void; submitLabel: string } | null,
  invoices: [] as Array<{ tenantId: string; estimateId: string; milestoneId: string }>,
  actions: new Map<string, (() => void)[]>(),
  rows: [] as Array<() => void>,
  dialog: null as {
    open: boolean
    onConfirm: () => void
    onOpenChange: (open: boolean) => void
  } | null,
}))

vi.mock('react', async (original) => ({
  ...(await original<typeof React>()),
  useState: (initial: unknown) => {
    const index = mocks.stateIndex++
    // Order of useState calls: query, creating, newClientId, newTitle, creatingClient, toDelete, newFormat.
    if (index === 2)
      return [
        mocks.clientId,
        (value: string) => {
          mocks.clientId = value
        },
      ]
    if (index === 6)
      return [
        mocks.format,
        (value: 'sections' | 'table') => {
          mocks.format = value
        },
      ]
    return [index === 5 ? mocks.target : initial, index === 5 ? mocks.setTarget : vi.fn()]
  },
}))
vi.mock('@doscientos/ui', () => {
  const Container = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    Button: Container,
    Checkbox: Container,
    Popover: ({ trigger }: { trigger: ReactNode }) => <>{trigger}</>,
    Badge: Container,
    Input: () => null,
    IconButton: ({ label, onPress }: { label: string; onPress: () => void }) => {
      mocks.actions.set(label, [...(mocks.actions.get(label) ?? []), onPress])
      return <button aria-label={label} />
    },
    DropdownMenuTrigger: Container,
    DropdownMenuContent: Container,
    DropdownMenuSeparator: () => <hr />,
    DropdownMenuItem: ({
      children,
      'aria-label': label,
      onAction,
    }: {
      children: ReactNode
      'aria-label': string
      onAction: () => void
    }) => {
      mocks.actions.set(label, [...(mocks.actions.get(label) ?? []), onAction])
      return <button aria-label={label}>{children}</button>
    },
    ConfirmDialog: (props: NonNullable<typeof mocks.dialog>) => {
      mocks.dialog = props
      return null
    },
    Table: Container,
    TableBody: Container,
    TableCell: Container,
    TableFooter: Container,
    TableHead: Container,
    TableHeader: Container,
    TableRow: Container,
    toast: { error: mocks.error },
  }
})
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/presupuestos">{children}</a>,
  useSearch: () => ({}),
  useNavigate: () => mocks.navigate,
}))
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey: unknown[] }) =>
    queryKey[2] === 'pending-changes'
      ? { data: [], isPending: false, isError: false }
      : queryKey[2] === 'count-all'
        ? { data: 2, isPending: false, isError: false }
        : queryKey[2] === 'count-follow-up'
          ? { data: 1, isPending: false, isError: false }
          : queryKey[2] === 'filtered-total'
            ? { data: 13100, isPending: false, isError: false }
            : { data: { items: [draft, sent], count: 2 }, isPending: false, isError: false },
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}))
vi.mock('@/features/auth', () => ({ can, useSession: () => ({ role: mocks.role }) }))
vi.mock('@/shared/store/store', () => ({
  useTenantData: () => ({
    tenant: { id: 'tenant' },
    estimates: [draft, sent],
    clients: [{ id: 'client', name: 'Cliente' }],
    invoices: mocks.invoices,
  }),
}))
vi.mock('../application/estimate-actions', () => ({ deleteEstimate: mocks.remove }))
vi.mock('@/features/clients/ui/client-form-dialog', () => ({ ClientFormDialog: () => null }))
vi.mock('@/shared/ui/form', () => ({
  SelectField: (props: Parameters<typeof SelectField>[0]) => {
    mocks.selectLabels.push(props.label)
    if (props.label === 'Cliente') mocks.clientPicker = props
    return null
  },
  TextField: () => null,
}))
vi.mock('@/shared/ui/form-drawer', () => ({
  FormDrawer: (props: NonNullable<typeof mocks.form> & { children: ReactNode }) => {
    mocks.form = props
    return <div>{props.children}</div>
  },
}))
vi.mock('@/shared/ui/page-states', () => ({ EmptyPanel: () => null }))
vi.mock('@/shared/ui/navigable-table-row', () => ({
  NavigableTableRow: ({ children, onOpen }: { children: ReactNode; onOpen: () => void }) => {
    mocks.rows.push(onOpen)
    return <div>{children}</div>
  },
}))
vi.mock('@/shared/ui/use-pagination', () => ({
  useServerPagination: () => ({ page: 1, pageSize: 10, total: 2, setTotal: vi.fn() }),
  TablePagination: () => null,
}))
vi.mock('@/shared/ui/workspace-page-chrome', () => ({ WorkspacePageHeading: () => null }))
vi.mock('./estimate-format-picker', () => ({
  EstimateFormatPicker: (props: NonNullable<typeof mocks.picker>) => {
    mocks.picker = props
    return null
  },
}))

import { EstimateListPage } from './estimate-list-page'

beforeEach(() => {
  vi.clearAllMocks()
  mocks.role = 'admin'
  mocks.target = null
  mocks.stateIndex = 0
  mocks.actions.clear()
  mocks.rows = []
  mocks.dialog = null
  mocks.clientId = ''
  mocks.format = 'sections'
  mocks.selectLabels = []
  mocks.clientPicker = null
  mocks.picker = null
  mocks.form = null
  mocks.invoices = []
})

describe('estimate list actions', () => {
  it('opens the corresponding estimate from its row', () => {
    renderToStaticMarkup(<EstimateListPage />)
    mocks.rows[1]?.()
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/presupuestos/$estimateId',
      params: { estimateId: 'sent' },
    })
  })
  it.each([
    { format: 'sections', purpose: 'contract' },
    { format: 'table', purpose: 'work' },
  ] as const)('creates the $purpose type with its $format format', ({ format, purpose }) => {
    renderToStaticMarkup(<EstimateListPage />)
    expect(mocks.clientPicker).toMatchObject({
      value: '',
      options: [{ value: 'client', label: 'Cliente' }],
      searchable: true,
      placeholder: 'Selecciona un cliente',
      emptyMessage: 'No se encontraron clientes',
    })
    mocks.form?.onSubmit()
    expect(mocks.navigate).not.toHaveBeenCalled()
    mocks.clientPicker?.onChange('client')
    expect(mocks.picker?.value).toBe('sections')
    expect(mocks.selectLabels).not.toContain('Tipo de presupuesto')
    mocks.picker?.onChange(format)
    mocks.stateIndex = 0
    renderToStaticMarkup(<EstimateListPage />)
    expect(mocks.picker?.value).toBe(format)
    mocks.form?.onSubmit()
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/presupuestos/nuevo',
      search: { clientId: 'client', title: '', format, purpose },
    })
  })

  it('offers opening and deleting drafts on mobile and desktop, but never deletes a published estimate', () => {
    const html = renderToStaticMarkup(<EstimateListPage />)
    expect(html).toContain('aria-label="Acciones de presupuesto P-1"')
    expect(mocks.actions.get('Abrir presupuesto P-1')).toHaveLength(2)
    expect(mocks.actions.get('Eliminar presupuesto P-1')).toHaveLength(2)
    expect(mocks.actions.has('Acciones de presupuesto P-2')).toBe(false)
    expect(mocks.actions.has('Eliminar presupuesto P-2')).toBe(false)
    mocks.actions.get('Abrir presupuesto P-1')?.[0]?.()
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/presupuestos/$estimateId',
      params: { estimateId: 'draft' },
    })
    mocks.actions.get('Eliminar presupuesto P-1')?.[1]?.()
    expect(mocks.setTarget).toHaveBeenCalledWith(draft)
    expect(mocks.remove).not.toHaveBeenCalled()
  })

  it('deletes the selected draft only after confirmation and closes the dialog on cancel', () => {
    mocks.target = draft
    renderToStaticMarkup(<EstimateListPage />)
    expect(mocks.dialog?.open).toBe(true)
    mocks.dialog?.onOpenChange(false)
    expect(mocks.setTarget).toHaveBeenCalledWith(null)
    expect(mocks.remove).not.toHaveBeenCalled()
    mocks.dialog?.onConfirm()
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith('draft')
  })

  it('does not offer or execute deletion without write permission', () => {
    mocks.role = 'user'
    mocks.target = draft
    renderToStaticMarkup(<EstimateListPage />)
    expect(mocks.actions.has('Eliminar presupuesto P-1')).toBe(false)
    mocks.dialog?.onConfirm()
    expect(mocks.remove).not.toHaveBeenCalled()
  })

  it('does not offer deletion for legacy drafts with an issued invoice', () => {
    mocks.invoices = [{ tenantId: 'tenant', estimateId: 'draft', milestoneId: 'milestone' }]
    renderToStaticMarkup(<EstimateListPage />)
    expect(mocks.actions.has('Eliminar presupuesto P-1')).toBe(false)
    expect(mocks.actions.has('Acciones de presupuesto P-1')).toBe(false)
    expect(mocks.rows).toHaveLength(2)
  })

  it('shows a clear error if deletion becomes invalid after opening confirmation', () => {
    mocks.target = draft
    mocks.remove.mockImplementationOnce(() => {
      throw new Error('El presupuesto tiene facturas emitidas')
    })
    renderToStaticMarkup(<EstimateListPage />)
    mocks.dialog?.onConfirm()
    expect(mocks.error).toHaveBeenCalledWith('No se pudo eliminar el presupuesto', {
      description: 'El presupuesto tiene facturas emitidas',
    })
    expect(mocks.setTarget).not.toHaveBeenCalledWith(null)
  })
})
