import type { ReactNode } from 'react'
import type * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ClientsPage } from './clients-page'

const mocks = vi.hoisted(() => ({
  archived: false,
  hasClientTypes: true,
  contactsEnabled: false,
  typeError: false,
  refetch: vi.fn(),
  clients: [] as { id: string; name: string; archivedAt?: string }[],
  target: null as { id: string; name: string } | null,
  stateIndex: 0,
  setImportOpen: vi.fn(),
  setWorkbookOpen: vi.fn(),
  setContactsOpen: vi.fn(),
  setTarget: vi.fn(),
  navigate: vi.fn(),
  update: vi.fn(),
  actions: new Map<string, (() => void)[]>(),
  rows: [] as Array<() => void>,
  confirm: null as (() => void) | null,
}))

vi.mock('react', async (original) => ({
  ...(await original<typeof React>()),
  useState: (initial: unknown) => {
    const index = mocks.stateIndex++
    return [
      index === 2 ? mocks.archived : index === 3 ? mocks.target : initial,
      index === 0
        ? mocks.setImportOpen
        : index === 3
          ? mocks.setTarget
          : index === 4
            ? mocks.setWorkbookOpen
            : index === 5
              ? mocks.setContactsOpen
              : vi.fn(),
    ]
  },
}))
vi.mock('@doscientos/ui', () => {
  const Container = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    Button: ({ children, onPress }: { children?: ReactNode; onPress?: () => void }) => {
      if (typeof children === 'string' && onPress)
        mocks.actions.set(children, [...(mocks.actions.get(children) ?? []), onPress])
      return <button>{children}</button>
    },
    buttonVariants: () => '',
    Checkbox: Container,
    Popover: ({ trigger }: { trigger: ReactNode }) => <>{trigger}</>,
    ConfirmDialog: ({ onConfirm }: { onConfirm: () => void }) => {
      mocks.confirm = onConfirm
      return null
    },
    IconButton: ({
      label,
      onPress,
      isDisabled,
    }: {
      label: string
      onPress: () => void
      isDisabled?: boolean
    }) => {
      mocks.actions.set(label, [...(mocks.actions.get(label) ?? []), onPress])
      return <button aria-label={label} disabled={isDisabled} />
    },
    Input: () => null,
    PageHeader: Container,
    PageHeaderActions: Container,
    PageHeaderDescription: Container,
    PageHeaderHeading: Container,
    PageHeaderTitle: Container,
    Table: Container,
    TableBody: Container,
    TableCell: Container,
    TableHead: Container,
    TableHeader: Container,
    TableRow: Container,
  }
})
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ google }: { google?: boolean }) => ({
    data: google
      ? { enabled: mocks.contactsEnabled }
      : mocks.hasClientTypes
        ? [{ value: 'type' }]
        : [],
    isError: mocks.typeError,
    refetch: mocks.refetch,
  }),
}))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/clientes">{children}</a>,
  useNavigate: () => mocks.navigate,
  useSearch: () => ({}),
}))
vi.mock('./google-contacts-dialog', () => ({ GoogleContactsDialog: () => null }))
vi.mock('@/features/auth', () => ({ useSession: () => ({ userId: 'user' }) }))
vi.mock('../application/google-contacts-status', () => ({
  contactsStatusQuery: () => ({ google: true }),
}))
vi.mock('@/shared/store/store', () => ({
  newId: vi.fn(),
  updateTenantData: mocks.update,
  useTenantData: () => ({
    tenant: { id: 'tenant' },
    clients: mocks.clients,
  }),
}))
vi.mock('@/shared/ui/import-dialog', () => ({ ImportDialog: () => null }))
vi.mock('@/shared/ui/page-states', () => ({
  EmptyPanel: ({
    title,
    description,
    children,
  }: {
    title: string
    description: string
    children: ReactNode
  }) => (
    <div>
      {title}
      {description}
      {children}
    </div>
  ),
}))
vi.mock('@/shared/ui/navigable-table-row', () => ({
  NavigableTableRow: ({ children, onOpen }: { children: ReactNode; onOpen: () => void }) => {
    mocks.rows.push(onOpen)
    return <div>{children}</div>
  },
}))
vi.mock('@/shared/ui/use-pagination', () => ({
  usePagination: (items: unknown[]) => ({ pageItems: items }),
  TablePagination: () => null,
}))
vi.mock('../application/client-types', () => ({ clientTypesQuery: () => ({}) }))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.stateIndex = 0
  mocks.archived = false
  mocks.hasClientTypes = true
  mocks.contactsEnabled = false
  mocks.typeError = false
  mocks.clients = [
    { id: 'active', name: 'Ana' },
    { id: 'archived', name: 'Bea', archivedAt: '2026-01-01' },
  ]
  mocks.target = null
  mocks.actions.clear()
  mocks.rows = []
  mocks.confirm = null
})

describe('client Excel import action', () => {
  it('opens the import dialog from a labeled icon button without visible text', () => {
    const html = renderToStaticMarkup(<ClientsPage />)
    expect(html).toContain('<button aria-label="Importar de Excel"></button>')
    mocks.actions.get('Importar de Excel')?.[0]?.()
    expect(mocks.setImportOpen).toHaveBeenCalledWith(true)
  })

  it('offers the mapped workbook for clients or centres independently of the legacy action', () => {
    mocks.hasClientTypes = false
    const html = renderToStaticMarkup(<ClientsPage />)
    expect(html).toContain('Importar clientes y centros')
    mocks.actions.get('Importar clientes y centros')?.[0]?.()
    expect(mocks.setWorkbookOpen).toHaveBeenCalledWith(true)
    expect(mocks.setImportOpen).not.toHaveBeenCalled()
  })

  it('keeps the import icon disabled when no client types are available', () => {
    mocks.hasClientTypes = false
    const html = renderToStaticMarkup(<ClientsPage />)
    expect(html).toContain('<button aria-label="Importar de Excel" disabled=""></button>')
  })

  it('offers a retry when client types cannot be loaded', () => {
    mocks.typeError = true
    const html = renderToStaticMarkup(<ClientsPage />)
    expect(html).toContain('No se pudieron cargar los tipos de cliente')
    mocks.actions.get('Reintentar')?.[0]?.()
    expect(mocks.refetch).toHaveBeenCalledOnce()
  })

  it('distinguishes no archived clients from a search with no results', () => {
    mocks.archived = true
    mocks.clients = [{ id: 'active', name: 'Ana' }]
    const html = renderToStaticMarkup(<ClientsPage />)
    expect(html).toContain('No hay clientes archivados')
    expect(html).toContain('Ver clientes activos')
    expect(html).not.toContain('Limpiar búsqueda')
  })
})

describe('client row actions', () => {
  it('opens the client from its row', () => {
    renderToStaticMarkup(<ClientsPage />)
    mocks.rows[0]?.()
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/clientes/$clientId',
      params: { clientId: 'active' },
    })
  })
  it('offers labeled edit and archive actions for mobile and desktop', () => {
    const html = renderToStaticMarkup(<ClientsPage />)
    expect(html.match(/aria-label="Editar Ana"/g)).toHaveLength(2)
    expect(html.match(/aria-label="Archivar Ana"/g)).toHaveLength(2)
    mocks.actions.get('Editar Ana')?.[0]?.()
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/clientes/$clientId/editar',
      params: { clientId: 'active' },
    })
    mocks.actions.get('Archivar Ana')?.[1]?.()
    expect(mocks.setTarget).toHaveBeenCalledWith(expect.objectContaining({ id: 'active' }))
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('restores only the selected archived client in both layouts', () => {
    mocks.archived = true
    renderToStaticMarkup(<ClientsPage />)
    expect(mocks.actions.get('Restaurar Bea')).toHaveLength(2)
    mocks.actions.get('Restaurar Bea')?.[0]?.()
    const update = mocks.update.mock.calls[0]?.[0] as (data: {
      clients: { id: string; archivedAt: string }[]
    }) => { clients: { id: string; archivedAt: string | null }[] }
    expect(
      update({
        clients: [
          { id: 'archived', archivedAt: 'old' },
          { id: 'other', archivedAt: 'old' },
        ],
      }).clients,
    ).toEqual([
      { id: 'archived', archivedAt: null },
      { id: 'other', archivedAt: 'old' },
    ])
  })

  it('archives only after confirmation', () => {
    mocks.target = { id: 'active', name: 'Ana' }
    renderToStaticMarkup(<ClientsPage />)
    expect(mocks.update).not.toHaveBeenCalled()
    mocks.confirm?.()
    const update = mocks.update.mock.calls[0]?.[0] as (data: { clients: { id: string }[] }) => {
      clients: { id: string; archivedAt?: string }[]
    }
    const clients = update({ clients: [{ id: 'active' }, { id: 'other' }] }).clients
    expect(clients[0]?.archivedAt).toEqual(expect.any(String))
    expect(clients[1]?.archivedAt).toBeUndefined()
  })
})

it('offers the Google Contacts entry only when the server reports availability', () => {
  expect(renderToStaticMarkup(<ClientsPage />)).not.toContain('Importar desde Google')
  mocks.stateIndex = 0
  mocks.contactsEnabled = true
  expect(renderToStaticMarkup(<ClientsPage />)).toContain('Importar desde Google')
  mocks.actions.get('Importar desde Google')?.at(-1)?.()
  expect(mocks.setContactsOpen).toHaveBeenCalledWith(true)
  expect(mocks.navigate).not.toHaveBeenCalled()
})
