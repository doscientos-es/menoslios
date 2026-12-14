import { Fragment, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { SuppliersPage } from './suppliers-page'

const mocks = vi.hoisted(() => ({
  queryState: 'success' as 'success' | 'pending' | 'error',
  suppliers: [] as Array<{
    id: string
    tenant_id: string
    name: string
    email: string
    phone: string
    legal_name?: string
    tax_id?: string
  }>,
  refetch: vi.fn(),
  save: vi.fn(),
}))

vi.mock('@doscientos/ui', () => {
  const Container = ({ children, className }: { children?: ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  )
  return {
    Badge: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
    Button: ({
      children,
      onPress,
      'aria-label': ariaLabel,
    }: {
      children?: ReactNode
      onPress?: () => void
      'aria-label'?: string
    }) => (
      <button aria-label={ariaLabel} onClick={onPress}>
        {children}
      </button>
    ),
    FilterBar: Container,
    IconButton: ({
      children,
      onPress,
      label,
    }: {
      children?: ReactNode
      onPress?: () => void
      label: string
    }) => (
      <button aria-label={label} onClick={onPress}>
        {children}
      </button>
    ),
    Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
    Skeleton: Container,
    Table: ({
      children,
      containerClassName,
    }: {
      children?: ReactNode
      containerClassName?: string
    }) => (
      <div className={containerClassName}>
        <table>{children}</table>
      </div>
    ),
    TableBody: ({ children }: { children?: ReactNode }) => <tbody>{children}</tbody>,
    TableCell: ({ children }: { children?: ReactNode }) => <td>{children}</td>,
    TableHeader: ({ children }: { children?: ReactNode }) => <thead>{children}</thead>,
    TableRow: ({ children }: { children?: ReactNode }) => <tr>{children}</tr>,
    toast: { success: vi.fn(), error: vi.fn() },
  }
})
vi.mock('@tanstack/react-query', () => ({
  useQuery: () => ({
    data: mocks.queryState === 'success' ? mocks.suppliers : undefined,
    isPending: mocks.queryState === 'pending',
    isError: mocks.queryState === 'error',
    isSuccess: mocks.queryState === 'success',
    error: new Error('Error de prueba'),
    refetch: mocks.refetch,
  }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}))
vi.mock('@/shared/store/store', () => ({ useTenantData: () => ({ tenant: { id: 'tenant' } }) }))
vi.mock('@/shared/ui/form', () => ({
  TextField: ({ label, helper }: { label: string; helper?: string }) => (
    <div>
      <span>{label}</span>
      {helper ? <span>{helper}</span> : null}
    </div>
  ),
  SelectField: ({
    label,
    value,
    options,
  }: {
    label: string
    value: string
    options: Array<{ value: string; label: string }>
  }) => (
    <select aria-label={label} value={value} onChange={() => {}}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}))
vi.mock('@/shared/ui/form-drawer', () => ({ FormDrawer: () => null }))
vi.mock('@/shared/ui/page-states', () => ({
  EmptyPanel: ({
    icon,
    title,
    description,
    children,
  }: {
    icon: ReactNode
    title: string
    description?: string
    children?: ReactNode
  }) => (
    <section>
      {icon}
      <h2>{title}</h2>
      {description ? <p>{description}</p> : null}
      {children}
    </section>
  ),
}))
vi.mock('@/shared/ui/workspace-page-chrome', () => ({
  WorkspacePageHeading: ({ title, actions }: { title: string; actions?: ReactNode }) => (
    <header>
      <h1>{title}</h1>
      {actions}
    </header>
  ),
}))
vi.mock('@/shared/ui/table-columns', () => ({
  useTableColumns: (_key: string, definitions: ReadonlyArray<{ id: string; label: string }>) => ({
    visible: definitions,
  }),
  TableColumnsHeader: ({
    columns,
  }: {
    columns: { visible: Array<{ id: string; label: string }> }
  }) => (
    <>
      {columns.visible.map((column) => (
        <th key={column.id}>{column.label}</th>
      ))}
      <th>Acciones</th>
    </>
  ),
  TableColumnsCells: ({
    columns,
    cells,
  }: {
    columns: { visible: Array<{ id: string }> }
    cells: Record<string, ReactNode>
  }) => (
    <>
      {columns.visible.map((column) => (
        <Fragment key={column.id}>{cells[column.id]}</Fragment>
      ))}
    </>
  ),
}))
vi.mock('@/shared/ui/use-pagination', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    TablePagination: ({
      controller,
      noun,
    }: {
      controller: { from: number; to: number; total: number }
      noun: string
    }) => (
      <p>
        {controller.from}–{controller.to} de {controller.total} {noun}
      </p>
    ),
  }
})
vi.mock('../application/inventory-actions', () => ({
  listSuppliers: vi.fn(),
  saveSupplier: mocks.save,
}))

describe('suppliers page', () => {
  beforeEach(() => {
    mocks.queryState = 'success'
    mocks.suppliers = []
    mocks.refetch.mockClear()
    mocks.save.mockClear()
  })

  it('guides the first supplier setup with a clear action and useful next steps', () => {
    const html = renderToStaticMarkup(<SuppliersPage />)

    expect(html).toContain('Crea tu directorio de proveedores')
    expect(html).toContain('asociarlos al inventario')
    expect(html).toContain('Añadir primer proveedor')
    expect(html).not.toContain('Tus proveedores')
  })

  it('shows a searchable, filterable supplier table with contact actions and status', () => {
    mocks.suppliers = [
      {
        id: 'one',
        tenant_id: 'tenant',
        name: 'Suministros Norte',
        legal_name: 'Áridos del Norte SL',
        tax_id: 'B12345678',
        email: 'compras@example.com',
        phone: '+34 612 345 678',
      },
      {
        id: 'two',
        tenant_id: 'tenant',
        name: 'Materiales Centro',
        email: '',
        phone: '',
      },
      {
        id: 'three',
        tenant_id: 'tenant',
        name: 'Materiales Sur',
        email: 'correo-invalido',
        phone: '',
      },
    ]

    const html = renderToStaticMarkup(<SuppliersPage />)

    expect(html).toContain('Suministros Norte')
    expect(html).toContain('Áridos del Norte SL')
    expect(html).toContain('<th>NIF / IVA</th>')
    expect(html).toContain('<td>B12345678</td>')
    expect(html).toContain('NIF / IVA: B12345678')
    expect(html).toContain('Materiales Centro')
    expect(html).toContain('Materiales Sur')
    expect(html).toContain('<table>')
    expect(html).toContain('aria-label="Buscar proveedores"')
    expect(html).toContain('aria-label="Filtrar por correo"')
    expect(html).toContain('aria-label="Filtrar por teléfono"')
    expect(html).toContain('aria-label="Ordenar proveedores"')
    expect(html).toContain('Correo válido')
    expect(html).toContain('Correo por revisar')
    expect(html).toContain('mailto:compras%40example.com')
    expect(html).toContain('tel:+34612345678')
    expect(html).toContain('Sin correo de contacto')
    expect(html).toContain('correo-invalido · Correo no válido')
    expect(html).toContain('aria-label="Editar proveedor Suministros Norte"')
    expect(html).toContain('1–3 de 3 proveedores')
  })

  it('limits the visible responsive rows to the current pagination page', () => {
    mocks.suppliers = Array.from({ length: 12 }, (_, index) => ({
      id: String(index),
      tenant_id: 'tenant',
      name: `Proveedor ${String(index + 1).padStart(2, '0')}`,
      email: '',
      phone: '',
    }))

    const html = renderToStaticMarkup(<SuppliersPage />)

    expect(html).toContain('1–10 de 12 proveedores')
    expect(html).toContain('Proveedor 10')
    expect(html).not.toContain('Proveedor 11')
    expect(html).not.toContain('Proveedor 12')
  })

  it('provides a visible loading state', () => {
    mocks.queryState = 'pending'

    const html = renderToStaticMarkup(<SuppliersPage />)

    expect(html).toContain('Cargando proveedores…')
    expect(html).toContain('aria-label="Cargando proveedores"')
  })

  it('explains load failures and offers a retry action', () => {
    mocks.queryState = 'error'

    const html = renderToStaticMarkup(<SuppliersPage />)

    expect(html).toContain('No se pudieron cargar los proveedores: Error de prueba')
    expect(html).toContain('Reintentar')
  })
})
