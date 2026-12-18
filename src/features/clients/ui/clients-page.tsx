import {
  Button,
  ConfirmDialog,
  IconButton,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
} from '@doscientos/ui'
import { Archive, ArrowCounterClockwise, PencilSimple, UploadSimple } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

import { useSession } from '@/features/auth'
import { formLimits } from '@/shared/domain/form-limits'
import { fuzzySearch } from '@/shared/domain/fuzzy-search'
import type { Client } from '@/shared/domain/types'
import { newId, updateTenantData, useTenantData } from '@/shared/store/store'
import { fieldIcons } from '@/shared/ui/field-icons'
import { ImportDialog } from '@/shared/ui/import-dialog'
import { NavigableTableRow } from '@/shared/ui/navigable-table-row'
import { EmptyPanel } from '@/shared/ui/page-states'
import { TableColumnsCells, TableColumnsHeader, useTableColumns } from '@/shared/ui/table-columns'
import { TablePagination, usePagination } from '@/shared/ui/use-pagination'
import { WorkspacePageHeading } from '@/shared/ui/workspace-page-chrome'

import { clientImportSchema, clientKeys, suggestClientType } from '../application/client-import'
import { clientTypesQuery } from '../application/client-types'
import { contactsStatusQuery } from '../application/google-contacts-status'
import { ClientImportOptionsDialog, type ClientImportOption } from './client-import-options-dialog'
import { DirectoryWorkbookDialog } from './directory-workbook-dialog'
import { GoogleContactsDialog } from './google-contacts-dialog'

const clientColumns = [
  { id: 'name', label: 'Cliente', required: true },
  { id: 'kind', label: 'Tipo' },
  { id: 'contact', label: 'Contacto' },
  { id: 'address', label: 'Obra' },
] as const

function ClientActions({
  client,
  archived,
  onEdit,
  onArchive,
  onRestore,
}: {
  client: Client
  archived: boolean
  onEdit: () => void
  onArchive: () => void
  onRestore: () => void
}) {
  return archived ? (
    <IconButton label={`Restaurar ${client.name}`} variant="outline" onPress={onRestore}>
      <ArrowCounterClockwise aria-hidden="true" className="size-4" />
    </IconButton>
  ) : (
    <>
      <IconButton label={`Editar ${client.name}`} variant="outline" onPress={onEdit}>
        <PencilSimple aria-hidden="true" className="size-4" />
      </IconButton>
      <IconButton label={`Archivar ${client.name}`} variant="ghost" onPress={onArchive}>
        <Archive aria-hidden="true" className="size-4" />
      </IconButton>
    </>
  )
}

type ClientListView = {
  query: string
  kindFilter: string
  showArchived: boolean
  page: number
  pageSize: number
}

const initialView: ClientListView = {
  query: '',
  kindFilter: '',
  showArchived: false,
  page: 1,
  pageSize: 10,
}
const ClientViewContext = createContext<{
  view: ClientListView
  remember: (view: ClientListView) => void
} | null>(null)

// Keep contact searches out of URLs and persistent browser storage.
export function ClientListScope({ children }: { children: ReactNode }) {
  const [view, remember] = useState(initialView)
  return (
    <ClientViewContext.Provider value={{ view, remember }}>{children}</ClientViewContext.Provider>
  )
}

export function ClientsPage() {
  const scope = useContext(ClientViewContext)
  const view = scope?.view ?? initialView
  const remember = scope?.remember
  const { clients, tenant } = useTenantData()
  const types = useQuery(clientTypesQuery(tenant.id))
  const contacts = useQuery(contactsStatusQuery(tenant.id, useSession()?.userId))
  const navigate = useNavigate()
  const [importOpen, setImportOpen] = useState(false)
  const [query, setQuery] = useState(view.query)
  const [showArchived, setShowArchived] = useState(view.showArchived)
  const [toArchive, setToArchive] = useState<Client | null>(null)
  const [workbookOpen, setWorkbookOpen] = useState(false)
  const [contactsOpen, setContactsOpen] = useState(false)
  const [importOptionsOpen, setImportOptionsOpen] = useState(false)
  const contactsCallback = useSearch({ from: '/clientes/' }).contacts
  // Memoized: the import preview is recomputed whenever these keys change.
  const keysForImport = useMemo(
    () => (importOpen ? clientKeys(clients, tenant.id) : undefined),
    [importOpen, clients, tenant.id],
  )
  // Client type chosen for each Excel sheet; by default the type named like the sheet.
  const [importKinds, setImportKinds] = useState<Record<string, string>>({})
  const importKindFor = (sheet: string | null) =>
    importKinds[sheet ?? ''] ?? suggestClientType(sheet, types.data ?? [])?.value ?? ''

  const [kindFilter, setKindFilter] = useState(view.kindFilter)
  const typeLabels = new Map((types.data ?? []).map((type) => [type.value, type.label]))
  const visible = clients.filter(
    (client) =>
      Boolean(client.archivedAt) === showArchived &&
      (!kindFilter || client.kind === kindFilter) &&
      fuzzySearch(query, client.name, client.email, client.phone, client.taxId, client.address),
  )
  const hasClientsInView = clients.some((client) => Boolean(client.archivedAt) === showArchived)
  const pager = usePagination(
    visible,
    JSON.stringify([query, kindFilter, showArchived]),
    view.pageSize,
    view.page,
  )
  const { page, pageSize } = pager
  useEffect(() => {
    remember?.({ query, kindFilter, showArchived, page, pageSize })
  }, [remember, query, kindFilter, showArchived, page, pageSize])
  const columns = useTableColumns('clientes', clientColumns)

  function create() {
    void navigate({ to: '/clientes/nuevo' })
  }

  function chooseImport(option: ClientImportOption) {
    setImportOptionsOpen(false)
    if (option === 'clients') setImportOpen(true)
    if (option === 'workbook') setWorkbookOpen(true)
    if (option === 'google') setContactsOpen(true)
  }

  function edit(client: Client) {
    void navigate({ to: '/clientes/$clientId/editar', params: { clientId: client.id } })
  }

  function restore(client: Client) {
    updateTenantData((data) => ({
      ...data,
      clients: data.clients.map((item) =>
        item.id === client.id ? { ...item, archivedAt: null } : item,
      ),
    }))
  }

  return (
    <div className="space-y-8">
      <WorkspacePageHeading
        title="Clientes"
        actions={
          <>
            <Button
              aria-label="Importar"
              variant="outline"
              onPress={() => setImportOptionsOpen(true)}
            >
              <UploadSimple aria-hidden="true" className="size-4" /> Importar
            </Button>
            <Button onPress={create}>Nuevo cliente</Button>
          </>
        }
      />

      {types.isError ? (
        <div
          role="alert"
          className="border-destructive/30 bg-destructive/5 flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm"
        >
          <p className="min-w-0 flex-1">
            No se pudieron cargar los tipos de cliente para importar.
          </p>
          <Button size="sm" variant="outline" onPress={() => void types.refetch()}>
            Reintentar
          </Button>
        </div>
      ) : null}
      {types.isPending ? (
        <output className="text-muted-foreground block text-sm">
          Preparando la importación de clientes…
        </output>
      ) : null}
      {types.isSuccess && !types.data.length ? (
        <p className="text-muted-foreground text-sm">
          Añade un tipo en Ajustes → Listas para crear o importar clientes.
        </p>
      ) : null}

      {importOptionsOpen ? (
        <ClientImportOptionsDialog
          open
          onClose={() => setImportOptionsOpen(false)}
          onSelect={chooseImport}
          canImportClients={Boolean(types.data?.length) && !types.isError}
          googleAvailable={contacts.data?.enabled === true && !contacts.isError}
          googleLoading={contacts.isPending}
        />
      ) : null}
      {contactsOpen || contactsCallback ? (
        <GoogleContactsDialog
          open
          tenantId={tenant.id}
          returnTo="clients"
          callbackError={contactsCallback === 'error'}
          onClose={() => {
            setContactsOpen(false)
            if (contactsCallback) void navigate({ to: '/clientes', search: {}, replace: true })
          }}
        />
      ) : null}
      {workbookOpen ? (
        <DirectoryWorkbookDialog
          key={tenant.id}
          open
          tenantId={tenant.id}
          clients={clients}
          types={types.data ?? []}
          onClose={() => setWorkbookOpen(false)}
        />
      ) : null}
      {keysForImport ? (
        <ImportDialog
          key={tenant.id}
          open={importOpen}
          onClose={() => {
            setImportOpen(false)
            setImportKinds({})
          }}
          schema={clientImportSchema}
          existingKeys={keysForImport.blocking}
          advisoryKeys={keysForImport.advisory}
          chooseSheet
          onImport={(values, { sheet }) => {
            const kind = importKindFor(sheet)
            if (!types.data?.some((type) => type.value === kind))
              throw new Error('No hay tipos de cliente disponibles. Recarga y vuelve a intentarlo.')
            updateTenantData((data) => ({
              ...data,
              clients: [
                ...values.map((v) => ({ id: newId(), tenantId: data.tenant.id, ...v, kind })),
                ...data.clients,
              ],
            }))
          }}
        >
          {(sheet, multipleSheets) => (
            <label className="grid gap-1 text-sm">
              <span className="font-medium">
                Tipo de cliente{multipleSheets ? ' de esta hoja' : ''}
              </span>
              <select
                className="border-input bg-background w-full min-w-0 rounded-md border px-3 py-2 text-base"
                value={importKindFor(sheet)}
                onChange={(event) => {
                  const kind = event.target.value
                  setImportKinds((current) => ({ ...current, [sheet ?? '']: kind }))
                }}
              >
                {(types.data ?? []).map((type) => (
                  <option key={type.id} value={type.value}>
                    {type.label}
                  </option>
                ))}
              </select>
              <span className="text-muted-foreground text-xs">
                Todos los clientes importados reciben este tipo y luego puedes filtrarlos por él.
                Los tipos se crean y renombran en Personalización.
              </span>
            </label>
          )}
        </ImportDialog>
      ) : null}

      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          aria-label="Buscar clientes"
          maxLength={formLimits.searchQuery}
          placeholder="Buscar por nombre, email, teléfono o NIF"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {types.data && types.data.length > 1 ? (
          <select
            aria-label="Filtrar por tipo de cliente"
            className="border-input bg-background min-h-9 min-w-0 rounded-md border px-3 py-1.5 text-sm sm:w-56"
            value={kindFilter}
            onChange={(event) => setKindFilter(event.target.value)}
          >
            <option value="">Todos los tipos</option>
            {types.data.map((type) => (
              <option key={type.id} value={type.value}>
                {type.label}
              </option>
            ))}
          </select>
        ) : null}
        <Button variant="outline" onPress={() => setShowArchived((current) => !current)}>
          {showArchived ? 'Ver activos' : 'Ver archivados'}
        </Button>
      </div>

      {visible.length === 0 ? (
        !hasClientsInView && !showArchived ? (
          <EmptyPanel
            icon={fieldIcons.user}
            title={clients.length ? 'No tienes clientes activos' : 'Aún no tienes clientes'}
            description={
              clients.length
                ? 'Puedes crear un cliente o recuperar uno de los archivados.'
                : 'Añade a tu primer cliente para crearle un presupuesto.'
            }
          >
            <Button onPress={create}>
              {clients.length ? 'Nuevo cliente' : 'Crear mi primer cliente'}
            </Button>
            {clients.length ? (
              <Button variant="outline" onPress={() => setShowArchived(true)}>
                Ver archivados
              </Button>
            ) : null}
          </EmptyPanel>
        ) : !hasClientsInView ? (
          <EmptyPanel
            icon={fieldIcons.user}
            title="No hay clientes archivados"
            description="Los clientes que archives aparecerán aquí."
          >
            <Button variant="outline" onPress={() => setShowArchived(false)}>
              Ver clientes activos
            </Button>
          </EmptyPanel>
        ) : (
          <EmptyPanel
            icon={fieldIcons.search}
            title="Sin resultados"
            description={
              showArchived
                ? 'No hay clientes archivados que coincidan con tu búsqueda.'
                : 'Ningún cliente coincide con tu búsqueda.'
            }
          >
            <Button
              variant="outline"
              onPress={() => {
                setQuery('')
                setKindFilter('')
              }}
            >
              Limpiar búsqueda
            </Button>
          </EmptyPanel>
        )
      ) : (
        <>
          <ul className="space-y-3 md:hidden">
            {pager.pageItems.map((client) => (
              <li
                key={client.id}
                className="border-border bg-card space-y-3 rounded-lg border p-4 shadow-(--ui-shadow-hairline)"
              >
                <div className="min-w-0">
                  <Link
                    to="/clientes/$clientId"
                    params={{ clientId: client.id }}
                    className="text-primary font-medium break-words hover:underline"
                  >
                    {client.name}
                  </Link>
                  {client.phone ? (
                    <a
                      href={`tel:${client.phone}`}
                      className="text-primary block text-sm break-words"
                    >
                      {client.phone}
                    </a>
                  ) : null}
                  {client.email ? (
                    <p className="text-muted-foreground truncate text-xs">{client.email}</p>
                  ) : null}
                  {client.address ? (
                    <p className="text-muted-foreground mt-1 text-xs break-words">
                      {client.address}
                    </p>
                  ) : null}
                </div>
                <div className="flex justify-end gap-1">
                  <ClientActions
                    client={client}
                    archived={showArchived}
                    onEdit={() => edit(client)}
                    onArchive={() => setToArchive(client)}
                    onRestore={() => restore(client)}
                  />
                </div>
              </li>
            ))}
          </ul>
          <Table containerClassName="max-md:hidden">
            <TableHeader>
              <TableRow>
                <TableColumnsHeader columns={columns} tableName="clientes" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {pager.pageItems.map((client) => (
                <NavigableTableRow
                  key={client.id}
                  onOpen={() =>
                    void navigate({ to: '/clientes/$clientId', params: { clientId: client.id } })
                  }
                >
                  <TableColumnsCells
                    columns={columns}
                    cells={{
                      name: (
                        <TableCell className="font-medium break-words">
                          <Link
                            to="/clientes/$clientId"
                            params={{ clientId: client.id }}
                            className="text-primary hover:underline"
                          >
                            {client.name}
                          </Link>
                        </TableCell>
                      ),
                      kind: (
                        <TableCell className="break-words">
                          {typeLabels.get(client.kind ?? '') ?? ''}
                        </TableCell>
                      ),
                      contact: (
                        <TableCell>
                          {client.phone}
                          <div className="text-muted-foreground text-xs break-all">
                            {client.email}
                          </div>
                        </TableCell>
                      ),
                      address: <TableCell className="break-words">{client.address}</TableCell>,
                    }}
                  />
                  <TableCell className="text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <ClientActions
                        client={client}
                        archived={showArchived}
                        onEdit={() => edit(client)}
                        onArchive={() => setToArchive(client)}
                        onRestore={() => restore(client)}
                      />
                    </div>
                  </TableCell>
                </NavigableTableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
      <TablePagination controller={pager} noun="clientes" />

      <ConfirmDialog
        open={toArchive !== null}
        onOpenChange={(open) => {
          if (!open) setToArchive(null)
        }}
        title="¿Archivar cliente?"
        description={
          toArchive
            ? `«${toArchive.name}» se ocultará de la lista activa. Sus centros y documentos se conservarán.`
            : null
        }
        confirmLabel="Archivar"
        onConfirm={() => {
          if (!toArchive) return
          const id = toArchive.id
          const archivedAt = new Date().toISOString()
          updateTenantData((data) => ({
            ...data,
            clients: data.clients.map((item) => (item.id === id ? { ...item, archivedAt } : item)),
          }))
          setToArchive(null)
        }}
      />
    </div>
  )
}
