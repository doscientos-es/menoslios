import {
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
  Input,
  Skeleton,
  toast,
} from '@doscientos/ui'
import { Buildings, EnvelopeSimple, MagnifyingGlass, Phone, Plus } from '@phosphor-icons/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'

import { useTenantData } from '@/shared/store/store'
import { TextField } from '@/shared/ui/form'
import { FormDialog } from '@/shared/ui/form-dialog'
import { EmptyPanel } from '@/shared/ui/page-states'
import { WorkspacePageHeading } from '@/shared/ui/workspace-page-chrome'

import { listSuppliers, saveSupplier, type Supplier } from '../application/inventory-actions'
import { isSupplierEmail, supplierPhoneHref } from '../domain/supplier-order'

export function SuppliersPage() {
  const { tenant } = useTenantData()
  const queryClient = useQueryClient()
  const suppliers = useQuery({
    queryKey: ['suppliers', tenant.id],
    queryFn: () => listSuppliers(tenant.id),
  })
  const [form, setForm] = useState<Supplier | null>(null)
  const [query, setQuery] = useState('')
  const searchId = useId()
  const [saving, setSaving] = useState(false)
  const valid = Boolean(form?.name.trim() && (!form.email.trim() || isSupplierEmail(form.email)))
  const items = suppliers.data ?? []
  const search = query.trim().toLocaleLowerCase('es')
  const visible = items.filter((supplier) =>
    [supplier.name, supplier.email, supplier.phone].some((value) =>
      value.toLocaleLowerCase('es').includes(search),
    ),
  )
  const editing = form !== null && items.some((supplier) => supplier.id === form.id)
  const suppliersWithEmail = items.filter((supplier) => isSupplierEmail(supplier.email)).length

  function create() {
    setForm({
      id: crypto.randomUUID(),
      tenant_id: tenant.id,
      name: '',
      email: '',
      phone: '',
    })
  }

  async function save() {
    if (!form || !valid || saving) return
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
          </div>
        ) : null}
      </section>

      {suppliers.isPending ? (
        <section
          aria-label="Cargando proveedores"
          className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
        >
          {[0, 1, 2].map((item) => (
            <div key={item} className="space-y-4 rounded-xl border p-5" aria-hidden="true">
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-9 w-28 justify-self-end" />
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
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-semibold">Tus proveedores</h2>
              <p className="text-muted-foreground mt-1 text-sm">
                {visible.length === items.length
                  ? `${items.length} ${items.length === 1 ? 'contacto' : 'contactos'} disponibles`
                  : `${visible.length} de ${items.length} contactos`}
              </p>
            </div>
            <div className="w-full sm:max-w-xs">
              <label htmlFor={searchId} className="sr-only">
                Buscar proveedores
              </label>
              <div className="relative">
                <MagnifyingGlass
                  aria-hidden="true"
                  className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2"
                />
                <Input
                  id={searchId}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Nombre, correo o teléfono"
                  className="pl-9"
                />
              </div>
            </div>
          </div>
          {visible.length ? (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {visible.map((supplier) => {
                const email = supplier.email.trim()
                const validEmail = isSupplierEmail(email)
                const phoneHref = supplierPhoneHref(supplier.phone)
                return (
                  <li key={supplier.id} className="min-w-0">
                    <Card className="border-l-primary/50 flex h-full flex-col overflow-hidden border-l-4">
                      <CardHeader className="flex flex-row items-start gap-3 pb-3">
                        <span
                          aria-hidden="true"
                          className="bg-primary/10 text-primary grid size-10 shrink-0 place-items-center rounded-xl"
                        >
                          <Buildings className="size-5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <CardTitle className="text-base break-words">{supplier.name}</CardTitle>
                          <p className="text-muted-foreground mt-1 text-xs">
                            {validEmail
                              ? 'Correo de compra disponible'
                              : email
                                ? 'Revisa el correo de compra'
                                : 'Añade un correo de compra'}
                          </p>
                        </div>
                      </CardHeader>
                      <CardContent className="flex-1 space-y-3 text-sm">
                        <div className="flex min-w-0 items-start gap-2.5">
                          <EnvelopeSimple
                            aria-hidden="true"
                            className="text-muted-foreground mt-0.5 size-4 shrink-0"
                          />
                          {validEmail ? (
                            <a
                              href={`mailto:${encodeURIComponent(email)}`}
                              className="min-w-0 break-all hover:underline"
                            >
                              {supplier.email}
                            </a>
                          ) : (
                            <span className="text-muted-foreground min-w-0 break-all">
                              {email ? `${email} · Correo no válido` : 'Sin correo de contacto'}
                            </span>
                          )}
                        </div>
                        <div className="flex min-w-0 items-start gap-2.5">
                          <Phone
                            aria-hidden="true"
                            className="text-muted-foreground mt-0.5 size-4 shrink-0"
                          />
                          {phoneHref ? (
                            <a href={phoneHref} className="break-all hover:underline">
                              {supplier.phone}
                            </a>
                          ) : (
                            <span className="text-muted-foreground">
                              {supplier.phone || 'Sin teléfono de contacto'}
                            </span>
                          )}
                        </div>
                      </CardContent>
                      <CardFooter className="mt-auto justify-end border-t pt-3">
                        <Button
                          variant="outline"
                          aria-label={`Editar proveedor ${supplier.name}`}
                          onPress={() => setForm(supplier)}
                        >
                          Editar datos
                        </Button>
                      </CardFooter>
                    </Card>
                  </li>
                )
              })}
            </ul>
          ) : (
            <EmptyPanel
              icon={<MagnifyingGlass />}
              title="No encontramos proveedores"
              description="Prueba con otro nombre, correo o teléfono."
            >
              <Button variant="outline" onPress={() => setQuery('')}>
                Limpiar búsqueda
              </Button>
            </EmptyPanel>
          )}
        </section>
      ) : null}
      <FormDialog
        open={form !== null}
        onOpenChange={(open) => {
          if (!open) setForm(null)
        }}
        title={editing ? 'Editar proveedor' : 'Añadir proveedor'}
        description="Completa los datos para tener a mano el contacto cuando necesites reponer material."
        submitLabel={editing ? 'Guardar cambios' : 'Añadir proveedor'}
        submitDisabled={!valid}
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
          placeholder="Nombre del proveedor"
          required
          maxLength={160}
          showCount
          value={form?.name ?? ''}
          onChange={(name) => setForm((old) => (old ? { ...old, name } : old))}
          className="sm:col-span-2"
        />
        <TextField
          label="Correo electrónico"
          type="email"
          placeholder="compras@proveedor.com"
          maxLength={254}
          icon={<EnvelopeSimple aria-hidden="true" className="size-4" />}
          showCount
          helper={
            form?.email.trim() && !isSupplierEmail(form.email)
              ? 'Introduce un correo válido para habilitar solicitudes por email.'
              : 'Opcional. Se usará para preparar un borrador de correo.'
          }
          value={form?.email ?? ''}
          onChange={(email) => setForm((old) => (old ? { ...old, email } : old))}
        />
        <TextField
          label="Teléfono"
          placeholder="Ej. +34 600 000 000"
          maxLength={50}
          icon={<Phone aria-hidden="true" className="size-4" />}
          helper="Opcional. Si el número es válido, podrás llamar desde aquí."
          value={form?.phone ?? ''}
          onChange={(phone) => setForm((old) => (old ? { ...old, phone } : old))}
        />
      </FormDialog>
    </div>
  )
}
