import {
  Badge,
  Button,
  FilterBar,
  IconButton,
  Input,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
  toast,
} from '@doscientos/ui'
import {
  Buildings,
  EnvelopeSimple,
  MagnifyingGlass,
  PencilSimple,
  Phone,
  Plus,
} from '@phosphor-icons/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { isValidContactPhone } from '@/shared/domain/contact-validation'
import { formLimits } from '@/shared/domain/form-limits'
import { statusVariant } from '@/shared/domain/status'
import { useTenantData } from '@/shared/store/store'
import { SelectField, TextField } from '@/shared/ui/form'
import { FormDialog } from '@/shared/ui/form-dialog'
import { EmptyPanel } from '@/shared/ui/page-states'
import { TableColumnsCells, TableColumnsHeader, useTableColumns } from '@/shared/ui/table-columns'
import { TablePagination, usePagination } from '@/shared/ui/use-pagination'
import { WorkspacePageHeading } from '@/shared/ui/workspace-page-chrome'

import { listSuppliers, saveSupplier, type Supplier } from '../application/inventory-actions'
import { filterSuppliers } from '../domain/supplier-directory'
import {
  isSupplierEmail,
  isValidSupplierContact,
  supplierPhoneHref,
} from '../domain/supplier-order'

const supplierColumnDefinitions = [
  { id: 'name', label: 'Proveedor', required: true },
  { id: 'email', label: 'Correo' },
  { id: 'phone', label: 'Teléfono' },
  { id: 'status', label: 'Estado' },
] as const

function SupplierEmail({ email }: { email: string }) {
  const trimmed = email.trim()
  if (isSupplierEmail(trimmed)) {
    return (
      <a href={`mailto:${encodeURIComponent(trimmed)}`} className="break-all hover:underline">
        {email}
      </a>
    )
  }
  return (
    <span className="text-muted-foreground break-all">
      {trimmed ? `${trimmed} · Correo no válido` : 'Sin correo de contacto'}
    </span>
  )
}

function SupplierPhone({ phone }: { phone: string }) {
  const href = supplierPhoneHref(phone)
  return href ? (
    <a href={href} className="break-all hover:underline">
      {phone}
    </a>
  ) : (
    <span className="text-muted-foreground">{phone || 'Sin teléfono de contacto'}</span>
  )
}

function SupplierStatus({ email }: { email: string }) {
  const status = isSupplierEmail(email.trim())
    ? { label: 'Correo válido', variant: statusVariant('empty') }
    : email.trim()
      ? { label: 'Correo por revisar', variant: statusVariant('needsReview') }
      : { label: 'Sin correo', variant: statusVariant('empty') }
  return <Badge variant={status.variant}>{status.label}</Badge>
}

export function SuppliersPage() {
  const { tenant } = useTenantData()
  const queryClient = useQueryClient()
  const suppliers = useQuery({
    queryKey: ['suppliers', tenant.id],
    queryFn: () => listSuppliers(tenant.id),
  })
  const [form, setForm] = useState<Supplier | null>(null)
  const [query, setQuery] = useState('')
  const [emailFilter, setEmailFilter] = useState<'all' | 'valid' | 'needs-review'>('all')
  const [phoneFilter, setPhoneFilter] = useState<'all' | 'present' | 'missing'>('all')
  const [sort, setSort] = useState<'name-asc' | 'name-desc'>('name-asc')
  const [saving, setSaving] = useState(false)
  const [showErrors, setShowErrors] = useState(false)
  const nameError = form && !form.name.trim() ? 'Escribe el nombre del proveedor.' : undefined
  const emailError =
    form?.email.trim() && !isSupplierEmail(form.email)
      ? 'Introduce un correo válido, por ejemplo compras@proveedor.com.'
      : undefined
  const phoneError =
    form?.phone.trim() && !isValidContactPhone(form.phone)
      ? 'Escribe de 9 a 15 dígitos; se permiten prefijo +, espacios, paréntesis y guiones, pero no letras.'
      : undefined
  const valid = Boolean(form?.name.trim() && isValidSupplierContact(form))
  const items = suppliers.data ?? []
  const visible = filterSuppliers(items, { query, email: emailFilter, phone: phoneFilter, sort })
  const pager = usePagination(visible, `${query}|${emailFilter}|${phoneFilter}|${sort}`)
  const columns = useTableColumns('proveedores', supplierColumnDefinitions)
  const editing = form !== null && items.some((supplier) => supplier.id === form.id)
  const suppliersWithEmail = items.filter((supplier) => isSupplierEmail(supplier.email)).length
  const suppliersWithPhone = items.filter((supplier) => Boolean(supplier.phone.trim())).length
  const filtersActive = Boolean(query.trim()) || emailFilter !== 'all' || phoneFilter !== 'all'

  function clearFilters() {
    setQuery('')
    setEmailFilter('all')
    setPhoneFilter('all')
    setSort('name-asc')
  }

  function create() {
    setShowErrors(false)
    setForm({
      id: crypto.randomUUID(),
      tenant_id: tenant.id,
      name: '',
      email: '',
      phone: '',
    })
  }

  async function save() {
    if (!form || saving) return
    setShowErrors(true)
    const firstInvalid = nameError
      ? 'supplier-name'
      : emailError
        ? 'supplier-email'
        : phoneError
          ? 'supplier-phone'
          : null
    if (firstInvalid) {
      document.querySelector<HTMLElement>(`[name="${firstInvalid}"]`)?.focus()
      return
    }
    if (!valid) return
    setSaving(true)
    try {
      await saveSupplier({
        ...form,
        name: form.name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
      })
      await queryClient.invalidateQueries({ queryKey: ['suppliers', tenant.id] })
      setForm(null)
      setShowErrors(false)
      toast.success('Proveedor guardado')
    } catch (error) {
      toast.error('No se pudo guardar el proveedor', {
        description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <WorkspacePageHeading
        title="Proveedores"
        actions={
          <Button onPress={create}>
            <Plus aria-hidden="true" className="size-4" /> Añadir proveedor
          </Button>
        }
      />
      <section className="border-primary/15 bg-primary/[0.025] flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4 sm:px-5">
        <p className="text-muted-foreground max-w-2xl text-sm">
          Guarda los datos de contacto para asociar cada proveedor a tus materiales y preparar
          solicitudes cuando falte stock. Los pedidos siempre los revisas y envías tú.
        </p>
        {suppliers.isSuccess ? (
          <div className="flex shrink-0 flex-wrap gap-2">
            <span className="bg-background inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
              <Buildings aria-hidden="true" className="text-primary size-4" />
              <output className="font-semibold tabular-nums">{items.length}</output>
              <span className="text-muted-foreground">
                {items.length === 1 ? 'proveedor' : 'proveedores'}
              </span>
            </span>
            <span className="bg-background inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
              <EnvelopeSimple aria-hidden="true" className="text-primary size-4" />
              <output className="font-semibold tabular-nums">{suppliersWithEmail}</output>
              <span className="text-muted-foreground">con correo válido</span>
            </span>
            <span className="bg-background inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
              <Phone aria-hidden="true" className="text-primary size-4" />
              <output className="font-semibold tabular-nums">{suppliersWithPhone}</output>
              <span className="text-muted-foreground">con teléfono</span>
            </span>
          </div>
        ) : null}
      </section>

      {suppliers.isPending ? (
        <section aria-label="Cargando proveedores" className="space-y-3 rounded-xl border p-4">
          {[0, 1, 2].map((item) => (
            <div key={item} className="flex items-center gap-4 py-2" aria-hidden="true">
              <Skeleton className="h-5 w-1/4" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 w-1/5" />
              <Skeleton className="h-9 w-9" />
            </div>
          ))}
          <output className="sr-only">Cargando proveedores…</output>
        </section>
      ) : null}
      {suppliers.isError ? (
        <section className="border-destructive/30 bg-destructive/5 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
          <p role="alert" className="text-sm">
            No se pudieron cargar los proveedores: {suppliers.error.message}
          </p>
          <Button variant="outline" onPress={() => void suppliers.refetch()}>
            Reintentar
          </Button>
        </section>
      ) : null}
      {suppliers.isSuccess && items.length === 0 ? (
        <EmptyPanel
          icon={<Buildings />}
          title="Crea tu directorio de proveedores"
          description="Añade los contactos a los que compras material. Después podrás asociarlos al inventario y preparar más rápido los pedidos que falten."
        >
          <Button onPress={create}>
            <Plus aria-hidden="true" className="size-4" /> Añadir primer proveedor
          </Button>
        </EmptyPanel>
      ) : null}
      {suppliers.isSuccess && items.length > 0 ? (
        <section aria-label="Directorio de proveedores" className="space-y-4">
          <div>
            <h2 className="font-semibold">Tus proveedores</h2>
            <p className="text-muted-foreground mt-1 text-sm">
              {visible.length} de {items.length} contactos
            </p>
          </div>
          <FilterBar>
            <Input
              aria-label="Buscar proveedores"
              maxLength={formLimits.searchQuery}
              placeholder="Nombre, correo o teléfono"
              className="sm:min-w-64 sm:flex-1"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <SelectField
              label="Filtrar por correo"
              hideLabel
              className="sm:w-48"
              value={emailFilter}
              options={[
                { value: 'all', label: 'Todos los correos' },
                { value: 'valid', label: 'Correo válido' },
                { value: 'needs-review', label: 'Correo por revisar' },
              ]}
              onChange={(value) => setEmailFilter(value as typeof emailFilter)}
            />
            <SelectField
              label="Filtrar por teléfono"
              hideLabel
              className="sm:w-48"
              value={phoneFilter}
              options={[
                { value: 'all', label: 'Todos los teléfonos' },
                { value: 'present', label: 'Con teléfono' },
                { value: 'missing', label: 'Sin teléfono' },
              ]}
              onChange={(value) => setPhoneFilter(value as typeof phoneFilter)}
            />
            <SelectField
              label="Ordenar proveedores"
              hideLabel
              className="sm:w-44"
              value={sort}
              options={[
                { value: 'name-asc', label: 'Nombre: A–Z' },
                { value: 'name-desc', label: 'Nombre: Z–A' },
              ]}
              onChange={(value) => setSort(value as typeof sort)}
            />
            {filtersActive || sort !== 'name-asc' ? (
              <Button variant="ghost" onPress={clearFilters}>
                Limpiar filtros
              </Button>
            ) : null}
          </FilterBar>
          {visible.length === 0 ? (
            <EmptyPanel
              icon={<MagnifyingGlass />}
              title="Sin resultados"
              description="Ningún proveedor coincide con la búsqueda y los filtros seleccionados."
            >
              <Button variant="outline" onPress={clearFilters}>
                Limpiar filtros
              </Button>
            </EmptyPanel>
          ) : (
            <>
              <ul className="space-y-3 md:hidden">
                {pager.pageItems.map((supplier) => (
                  <li
                    key={supplier.id}
                    className="bg-card space-y-3 rounded-lg border p-4 shadow-(--ui-shadow-hairline)"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <Buildings
                          aria-hidden="true"
                          className="text-primary mt-0.5 size-5 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="font-medium break-words">{supplier.name}</p>
                          <div className="mt-1 text-sm">
                            <SupplierEmail email={supplier.email} />
                          </div>
                          <div className="mt-1 text-sm">
                            <SupplierPhone phone={supplier.phone} />
                          </div>
                        </div>
                      </div>
                      <IconButton
                        label={`Editar proveedor ${supplier.name}`}
                        variant="outline"
                        onPress={() => setForm(supplier)}
                      >
                        <PencilSimple aria-hidden="true" className="size-4" />
                      </IconButton>
                    </div>
                    <SupplierStatus email={supplier.email} />
                  </li>
                ))}
              </ul>
              <Table containerClassName="max-md:hidden">
                <TableHeader>
                  <TableRow>
                    <TableColumnsHeader columns={columns} tableName="proveedores" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pager.pageItems.map((supplier) => (
                    <TableRow key={supplier.id}>
                      <TableColumnsCells
                        columns={columns}
                        cells={{
                          name: <TableCell className="font-medium">{supplier.name}</TableCell>,
                          email: (
                            <TableCell>
                              <SupplierEmail email={supplier.email} />
                            </TableCell>
                          ),
                          phone: (
                            <TableCell>
                              <SupplierPhone phone={supplier.phone} />
                            </TableCell>
                          ),
                          status: (
                            <TableCell>
                              <SupplierStatus email={supplier.email} />
                            </TableCell>
                          ),
                        }}
                      />
                      <TableCell className="text-right whitespace-nowrap">
                        <IconButton
                          label={`Editar proveedor ${supplier.name}`}
                          variant="outline"
                          onPress={() => setForm(supplier)}
                        >
                          <PencilSimple aria-hidden="true" className="size-4" />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <TablePagination controller={pager} noun="proveedores" />
            </>
          )}
        </section>
      ) : null}
      <FormDialog
        open={form !== null}
        onOpenChange={(open) => {
          if (!open) {
            setForm(null)
            setShowErrors(false)
          }
        }}
        title={editing ? 'Editar proveedor' : 'Añadir proveedor'}
        description="Completa los datos para tener a mano el contacto cuando necesites reponer material."
        submitLabel={editing ? 'Guardar cambios' : 'Añadir proveedor'}
        isSubmitting={saving}
        onSubmit={() => void save()}
      >
        <div className="border-border space-y-1 border-b pb-3 sm:col-span-2">
          <h3 className="text-sm font-medium">Datos del proveedor</h3>
          <p className="text-muted-foreground text-xs">
            El correo y el teléfono son opcionales. Menos Líos no envía pedidos automáticamente.
          </p>
        </div>
        <TextField
          label="Nombre"
          name="supplier-name"
          placeholder="Nombre del proveedor"
          required
          maxLength={160}
          showCount
          value={form?.name ?? ''}
          error={showErrors ? nameError : undefined}
          onChange={(name) => setForm((old) => (old ? { ...old, name } : old))}
          className="sm:col-span-2"
        />
        <TextField
          label="Correo electrónico"
          name="supplier-email"
          // Text input so our own message, not the browser bubble, explains the problem.
          inputMode="email"
          autoComplete="email"
          placeholder="compras@proveedor.com"
          maxLength={254}
          icon={<EnvelopeSimple aria-hidden="true" className="size-4" />}
          showCount
          helper="Opcional. Se usará para preparar un borrador de correo."
          error={showErrors ? emailError : undefined}
          value={form?.email ?? ''}
          onChange={(email) => setForm((old) => (old ? { ...old, email } : old))}
        />
        <TextField
          label="Teléfono"
          name="supplier-phone"
          placeholder="Ej. +34 600 000 000"
          maxLength={formLimits.phone}
          icon={<Phone aria-hidden="true" className="size-4" />}
          helper="Opcional. Si el número es válido, podrás llamar desde aquí."
          error={showErrors ? phoneError : undefined}
          value={form?.phone ?? ''}
          onChange={(phone) => setForm((old) => (old ? { ...old, phone } : old))}
        />
      </FormDialog>
    </div>
  )
}
