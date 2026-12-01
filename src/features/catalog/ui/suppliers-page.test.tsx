import type { ReactNode } from 'react'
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
  }>,
  refetch: vi.fn(),
  save: vi.fn(),
}))

vi.mock('@doscientos/ui', () => {
  const Container = ({ children, className }: { children?: ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  )
  return {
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
    Card: Container,
    CardContent: Container,
    CardFooter: Container,
    CardHeader: Container,
    CardTitle: ({ children }: { children?: ReactNode }) => <h3>{children}</h3>,
    Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
    Skeleton: Container,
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
}))
vi.mock('@/shared/ui/form-dialog', () => ({ FormDialog: () => null }))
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

  it('shows suppliers as contact cards with valid email and phone actions', () => {
    mocks.suppliers = [
      {
        id: 'one',
        tenant_id: 'tenant',
        name: 'Suministros Norte',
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

    expect(html).toContain('3')
    expect(html).toContain('1')
    expect(html).toContain('Suministros Norte')
    expect(html).toContain('Materiales Centro')
    expect(html).toContain('Materiales Sur')
    expect(html).toContain('mailto:compras%40example.com')
    expect(html).toContain('tel:+34612345678')
    expect(html).toContain('Sin correo de contacto')
    expect(html).toContain('correo-invalido · Correo no válido')
    expect(html).toContain('aria-label="Editar proveedor Suministros Norte"')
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
