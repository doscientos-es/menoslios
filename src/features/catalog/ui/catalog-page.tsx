import {
  Badge,
  Button,
  ConfirmDialog,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  FilterBar,
  IconButton,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
} from '@doscientos/ui'
import { UploadSimple } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'

import { supplierCatalogSources, useAiAccess, type SupplierCatalogSource } from '@/features/ai'
import { can, useSession } from '@/features/auth'
import { useModuleEnabled } from '@/features/product-modules'
import { formLimits } from '@/shared/domain/form-limits'
import { centsToInput, formatEuros, parseOptionalUnitPrice } from '@/shared/domain/money'
import type { CatalogItem, CatalogKind } from '@/shared/domain/types'
import { newId, updateTenantData, useTenantData } from '@/shared/store/store'
import { fieldIcons } from '@/shared/ui/field-icons'
import { FilterDisclosure } from '@/shared/ui/filter-disclosure'
import { SelectField, TextField } from '@/shared/ui/form'
import { FormDialog } from '@/shared/ui/form-dialog'
import { EmptyPanel } from '@/shared/ui/page-states'
import { TableColumnsCells, TableColumnsHeader, useTableColumns } from '@/shared/ui/table-columns'
import { RowActions, TableRowActions } from '@/shared/ui/table-row-actions'
import { TablePagination, usePagination } from '@/shared/ui/use-pagination'
import { WorkspacePageHeading } from '@/shared/ui/workspace-page-chrome'

import { readCatalogAttributes, saveCatalogItem } from '../application/catalog-actions'
import { listInventory } from '../application/inventory-actions'
import {
  displayCatalogAttribute,
  parseCatalogAttribute,
  type CatalogAttribute,
} from '../domain/catalog-attributes'
import { findCatalogItems } from '../domain/catalog-filter'
import {
  allocateCatalogReference,
  catalogReferenceError,
  catalogReferenceKey,
} from '../domain/catalog-reference'
import { CatalogAttributesDialog } from './catalog-attributes-dialog'
import { CatalogMappedImportDialog } from './catalog-mapped-import-dialog'
import { InventoryDialog } from './inventory-dialog'
import { MaterialShortages } from './material-shortages'
import { SupplierCatalogImportDialog } from './supplier-catalog-import-dialog'

const kindLabels: Record<CatalogKind, string> = {
  material: 'Material',
  labor: 'Mano de obra',
  other: 'Otros',
}

const kindOptions = Object.entries(kindLabels).map(([value, label]) => ({ value, label }))

const empty = {
  sku: '',
  name: '',
  kind: 'material' as CatalogKind,
  category: '',
  unit: 'ud',
  price: '',
}

const noAttributes: CatalogAttribute[] = []

export function CatalogPage() {
  const { tenant } = useTenantData()
  const session = useSession()
  return <CompanyCatalog key={`${tenant.id}:${session?.userId ?? ''}`} />
}

function CompanyCatalog() {
  const { catalog, tenant } = useTenantData()
  const session = useSession()
  const attributesQuery = useQuery({
    queryKey: ['catalog-attributes', tenant.id, session?.userId],
    queryFn: () => readCatalogAttributes(tenant.id),
    enabled: Boolean(session?.userId),
  })
  const attributes = attributesQuery.data ?? noAttributes
  const [attributesOpen, setAttributesOpen] = useState(false)
  const [attributeInputs, setAttributeInputs] = useState<Record<string, string>>({})
  const supplierImportAccess = useAiAccess(
    tenant.id,
    session?.role === 'admin' ? session.userId : undefined,
  )
  const procurement = useModuleEnabled(tenant.id, 'procurement')
  const columns = useTableColumns(`catalogo:${tenant.id}:${session?.userId ?? ''}`, [
    { id: 'sku', label: 'Ref.' },
    { id: 'name', label: 'Artículo', required: true },
    { id: 'kind', label: 'Tipo' },
    { id: 'stock', label: 'Stock', available: procurement },
    { id: 'price', label: 'Precio', headClassName: 'text-right' },
    ...attributes.map((attribute) => ({
      id: attribute.id,
      label: attribute.label,
      defaultHidden: true,
    })),
  ])
  const inventory = useQuery({
    queryKey: ['inventory', tenant.id],
    queryFn: () => listInventory(tenant.id),
    enabled: procurement,
  })
  const navigate = useNavigate({ from: '/catalogo' })
  const search = useSearch({ from: '/catalogo' })
  const query = search.q ?? ''
  const zeroPriceOnly = search.precio === 'cero'
  const unpricedOnly = search.precio === 'sin-precio'
  const setQuery = (q: string) =>
    void navigate({
      search: (current) => ({
        ...(q ? { q } : {}),
        ...(current.precio ? { precio: current.precio } : {}),
      }),
      replace: true,
    })
  const setPriceFilter = (value: string) =>
    void navigate({
      search: (current) => ({
        ...(current.q ? { q: current.q } : {}),
        ...(value === 'cero' || value === 'sin-precio' ? { precio: value } : {}),
      }),
      replace: true,
    })
  const [kindFilter, setKindFilter] = useState<'all' | CatalogKind>('all')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [supplierImport, setSupplierImport] = useState<SupplierCatalogSource | null>(null)
  const [editingSnapshot, setEditingSnapshot] = useState<CatalogItem | null>(null)
  const editingId = editingSnapshot?.id ?? null
  const [form, setForm] = useState(empty)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [showErrors, setShowErrors] = useState(false)
  const saveRunning = useRef(false)
  const price = parseOptionalUnitPrice(form.price, Math.round(formLimits.monetaryAmount * 100))
  const editing = catalog.find((item) => item.id === editingId)
    const referenceError =
    form.sku.trim() || editing?.sku?.trim()
      ? catalogReferenceError(form.sku, catalog, editing)
      : null
  const nameError = !form.name.trim()
    ? 'Escribe un nombre para el artículo.'
    : form.name.trim().length > formLimits.catalogName
      ? `Máximo ${formLimits.catalogName} caracteres.`
      : undefined
  const skuError = referenceError ?? undefined
  const priceError = price.ok ? undefined : 'Introduce un importe válido en euros.'
  const [toDelete, setToDelete] = useState<CatalogItem | null>(null)
  const [stockItem, setStockItem] = useState<CatalogItem | null>(null)

  useEffect(() => {
    if (search.nuevo !== 'material') return
    if (can(session?.role, 'catalog:write')) {
      setSaveError('')
      setForm(empty)
      setEditingSnapshot(null)
      setDialogOpen(true)
    }
    void navigate({
      search: (current) => ({
        ...(current.q ? { q: current.q } : {}),
        ...(current.precio ? { precio: current.precio } : {}),
      }),
      replace: true,
    })
  }, [navigate, search.nuevo, session?.role])

  const [categoryFilter, setCategoryFilter] = useState('all')
  const categories = [...new Set(catalog.map((item) => item.category).filter(Boolean))].sort()

  const { items: visible, unpricedCount } = findCatalogItems(catalog, {
    query,
    kind: kindFilter,
    category: categoryFilter,
    zeroPriceOnly,
    unpricedOnly,
  })
  const pager = usePagination(
    visible,
    `${query}|${kindFilter}|${categoryFilter}|${search.precio ?? ''}`,
  )
  const filtered =
    query || kindFilter !== 'all' || categoryFilter !== 'all' || zeroPriceOnly || unpricedOnly

  function clearFilters() {
    void navigate({ search: {}, replace: true })
    setKindFilter('all')
    setCategoryFilter('all')
  }

  function set<K extends keyof typeof empty>(key: K, value: (typeof empty)[K]) {
    setForm((previous) => ({ ...previous, [key]: value }))
    setSaveError('')
  }

  function reset() {
    setSaveError('')
    setShowErrors(false)
    setDialogOpen(false)
    setForm(empty)
    setAttributeInputs({})
    setEditingSnapshot(null)
  }

  function create() {
    setSaveError('')
    setShowErrors(false)
    setForm(empty)
    setAttributeInputs({})
    setEditingSnapshot(null)
    setDialogOpen(true)
  }

  async function save() {
    if (saveRunning.current) return
    if (editingId && !editing) {
      setSaveError('El artículo ya no está en el catálogo.')
      return
    }

    setShowErrors(true)
    const firstInvalid = nameError
      ? 'catalog-name'
      : skuError
        ? 'catalog-sku'
        : priceError
          ? 'catalog-price'
          : null
    if (firstInvalid) {
      document.querySelector<HTMLElement>(`[name="${firstInvalid}"]`)?.focus()
      return
    }
    if (
      form.category.trim().length > formLimits.category ||
      form.unit.trim().length > formLimits.unit ||
      !price.ok
    )
      return
    const customAttributes = { ...editingSnapshot?.customAttributes }
    for (const attribute of attributes) {
      try {
        const value = parseCatalogAttribute(attributeInputs[attribute.id] ?? '', attribute.type)
        if (value === undefined) delete customAttributes[attribute.id]
        else customAttributes[attribute.id] = value
      } catch (error) {
        setSaveError(
          `${attribute.label}: ${error instanceof Error ? error.message : 'Valor inválido.'}`,
        )
        return
      }
    }
    const values = {
      sku:
        editing?.sku === form.sku
          ? editing.sku
          : form.sku.trim() ||
            allocateCatalogReference(new Set(catalog.map(({ sku }) => catalogReferenceKey(sku)))),
      ...(attributes.length ? { customAttributes } : {}),
      ...(editingSnapshot?.catalogRevision
        ? { catalogRevision: editingSnapshot.catalogRevision }
        : {}),
      name: form.name.trim(),
      kind: form.kind,
      category: form.category.trim(),
      unit: form.unit.trim() || 'ud',
      unitPriceCents: price.cents,
    }
    saveRunning.current = true
    setSaving(true)
    setSaveError('')
    try {
      await saveCatalogItem(
        { id: editingId ?? newId(), tenantId: tenant.id, ...values },
        editingSnapshot?.sku,
      )
      reset()
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'No se pudo guardar el artículo.')
    } finally {
      saveRunning.current = false
      setSaving(false)
    }
  }

  function edit(item: CatalogItem) {
    setSaveError('')
    setShowErrors(false)
    setDialogOpen(true)
    setEditingSnapshot(item)
    setAttributeInputs(
      Object.fromEntries(
        Object.entries(item.customAttributes ?? {}).map(([id, value]) => [
          id,
          displayCatalogAttribute(value),
        ]),
      ),
    )
    setForm({
      sku: item.sku,
      name: item.name,
      kind: item.kind,
      category: item.category,
      unit: item.unit,
      price: item.unitPriceCents === null ? '' : centsToInput(item.unitPriceCents),
    })
  }

  return (
    <div className="space-y-8">
      <WorkspacePageHeading
        title={procurement ? 'Catálogo e inventario' : 'Catálogo'}
        actions={
          <>
            {supplierImportAccess.data ? (
              <DropdownMenuTrigger>
                <Button aria-label="Importar catálogo" variant="outline">
                  <UploadSimple aria-hidden="true" className="size-4" /> Importar
                </Button>
                <DropdownMenuContent placement="bottom end">
                  <DropdownMenuItem onAction={() => setImportOpen(true)}>
                    Excel o CSV
                  </DropdownMenuItem>
                  {(['obramat', 'leroy-merlin'] as const).map((supplier) => (
                    <DropdownMenuItem key={supplier} onAction={() => setSupplierImport(supplier)}>
                      PDF de {supplierCatalogSources[supplier].name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenuTrigger>
            ) : (
              <IconButton
                label="Importar de Excel"
                variant="outline"
                onPress={() => setImportOpen(true)}
              >
                <UploadSimple aria-hidden="true" className="size-4" />
              </IconButton>
            )}
            {session?.role === 'admin' && !attributesQuery.isError ? (
              <Button variant="outline" onPress={() => setAttributesOpen(true)}>
                Atributos
              </Button>
            ) : null}
            <Button onPress={create}>Nuevo artículo</Button>
          </>
        }
      />

      {procurement ? (
        <>
          <p className="text-muted-foreground text-sm">
            Configura el stock de cada material para descontarlo al aceptar presupuestos. Los
            artículos marcados como «Sin controlar» no generan avisos de faltantes.
          </p>
          <MaterialShortages />
          {inventory.isError ? (
            <p role="alert">No se pudo cargar el stock. Reintenta recargando la página.</p>
          ) : null}
        </>
      ) : null}

      {attributesQuery.isError ? (
        <output className="text-muted-foreground block text-sm">
          No se pudieron cargar los atributos.{' '}
          <Button size="sm" variant="ghost" onPress={() => void attributesQuery.refetch()}>
            Reintentar
          </Button>
        </output>
      ) : null}
      {attributesOpen ? (
        <CatalogAttributesDialog
          attributes={attributes}
          tenantId={tenant.id}
          onAdded={() => attributesQuery.refetch()}
          onClose={() => setAttributesOpen(false)}
        />
      ) : null}
      {importOpen ? (
        <CatalogMappedImportDialog
          tenantId={tenant.id}
          userId={session?.userId ?? ''}
          catalog={catalog}
          attributes={attributes}
          onClose={() => setImportOpen(false)}
        />
      ) : null}
      {supplierImport && supplierImportAccess.data ? (
        <SupplierCatalogImportDialog
          key={`${tenant.id}:${supplierImport}`}
          tenantId={tenant.id}
          supplier={supplierImport}
          catalog={catalog}
          onClose={() => setSupplierImport(null)}
        />
      ) : null}

      <FormDialog
        open={dialogOpen}
        onOpenChange={(open) => (open ? setDialogOpen(true) : reset())}
        title={editingId ? 'Editar artículo' : 'Nuevo artículo'}
        description="Podrás usarlo al crear presupuestos."
        submitLabel={editingId ? 'Guardar cambios' : 'Añadir al catálogo'}
        isSubmitting={saving}
        onSubmit={() => void save()}
      >
        <TextField
          label="Nombre"
          name="catalog-name"
          minLength={1}
          maxLength={formLimits.catalogName}
          required
          showCount
          className="sm:col-span-2"
          placeholder="Ej. Alicatado de pared"
          icon={fieldIcons.tag}
          value={form.name}
          onChange={(v) => set('name', v)}
          error={showErrors ? nameError : undefined}
        />
                <TextField
          label="Referencia"
          name="catalog-sku"
          maxLength={formLimits.sku}
          placeholder="MAT-001"
          icon={fieldIcons.hash}
          helper={
            editing && !editing.sku.trim()
              ? 'Este artículo aún no tiene referencia. Puedes asignarla ahora.'
              : editing
                ? 'Tu código interno, único en esta empresa.'
                : 'Si la dejas vacía, se genera al guardar.'
          }
          value={form.sku}
          onChange={(v) => set('sku', v)}
          error={showErrors || form.sku.trim() ? skuError : undefined}
        />
        <SelectField
          label="Tipo"
          value={form.kind}
          options={kindOptions}
          onChange={(v) => set('kind', v as CatalogKind)}
        />
        <TextField
          label="Categoría"
          maxLength={formLimits.category}
          placeholder="Ej. Albañilería"
          helper="Sirve para filtrar el catálogo."
          value={form.category}
          onChange={(v) => set('category', v)}
        />
        <TextField
          label="Unidad"
          maxLength={formLimits.unit}
          placeholder="m², h, ud…"
          icon={fieldIcons.ruler}
          value={form.unit}
          onChange={(v) => set('unit', v)}
        />
        <TextField
          label="Precio unitario (€, sin IVA, opcional)"
          name="catalog-price"
          maxLength={18}
          className="sm:col-span-2"
          placeholder="Sin precio"
          icon={fieldIcons.euro}
          helper="Si lo dejas vacío, lo indicarás al añadir una partida."
          value={form.price}
          onChange={(v) => set('price', v)}
          error={priceError}
        />
        {attributes.length > 0 ? (
          <fieldset className="border-border grid gap-3 border-t pt-3 sm:col-span-2 sm:grid-cols-2">
            <legend className="pr-2 text-sm font-medium">Atributos</legend>
            {attributes.map((attribute) => {
              const onChange = (value: string) => {
                setAttributeInputs((previous) => ({ ...previous, [attribute.id]: value }))
                setSaveError('')
              }
              return attribute.type === 'boolean' ? (
                <SelectField
                  key={attribute.id}
                  label={attribute.label}
                  value={attributeInputs[attribute.id] ?? ''}
                  options={[
                    { value: '', label: 'Sin indicar' },
                    { value: 'Sí', label: 'Sí' },
                    { value: 'No', label: 'No' },
                  ]}
                  onChange={onChange}
                />
              ) : (
                <TextField
                  key={attribute.id}
                  label={attribute.label}
                  value={attributeInputs[attribute.id] ?? ''}
                  placeholder={attribute.type === 'url' ? 'https://…' : ''}
                  maxLength={
                    attribute.type === 'text'
                      ? 500
                      : attribute.type === 'url'
                        ? 2048
                        : attribute.type === 'number'
                          ? 32
                          : 3660
                  }
                  onChange={onChange}
                />
              )
            })}
          </fieldset>
        ) : null}
        {saveError ? (
          <p role="alert" className="text-destructive text-sm sm:col-span-2">
            {saveError}
          </p>
        ) : null}
      </FormDialog>

      <div className="space-y-2">
        <FilterBar>
          <Input
            aria-label="Buscar en el catálogo"
            maxLength={formLimits.searchQuery}
            placeholder="Buscar por referencia, nombre, categoría o unidad"
            className="sm:max-w-sm sm:flex-1"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <SelectField
            label="Filtrar por tipo"
            hideLabel
            className="sm:w-44"
            value={kindFilter}
            options={[{ value: 'all', label: 'Todos los tipos' }, ...kindOptions]}
            onChange={(v) => setKindFilter(v as 'all' | CatalogKind)}
          />
          <SelectField
            label="Filtrar por precio"
            hideLabel
            className="sm:w-44"
            value={search.precio ?? 'all'}
            options={[
              { value: 'all', label: 'Todos los precios' },
              { value: 'sin-precio', label: 'Sin precio' },
              { value: 'cero', label: 'Precio 0 €' },
            ]}
            onChange={setPriceFilter}
          />
          <FilterDisclosure activeCount={Number(categoryFilter !== 'all')}>
            <SelectField
              label="Filtrar por categoría"
              className="w-48 max-w-full"
              value={categoryFilter}
              options={[
                { value: 'all', label: 'Todas las categorías' },
                ...categories.map((c) => ({ value: c, label: c })),
              ]}
              onChange={setCategoryFilter}
            />
          </FilterDisclosure>
          {filtered ? (
            <Button variant="ghost" onPress={clearFilters}>
              Limpiar filtros
            </Button>
          ) : null}
        </FilterBar>

        {unpricedCount > 0 ? (
          <output className="text-muted-foreground block text-sm">
            {unpricedCount} {unpricedCount === 1 ? 'artículo sin precio' : 'artículos sin precio'}
            {query || kindFilter !== 'all' || categoryFilter !== 'all' ? ' con estos filtros' : ''}
          </output>
        ) : null}
      </div>

      {visible.length === 0 ? (
        catalog.length === 0 ? (
          <EmptyPanel
            icon={fieldIcons.tag}
            title="Tu catálogo está vacío"
            description="Guarda tus materiales y tu mano de obra. Puedes fijar el precio al añadirlos a un presupuesto."
          >
            <Button onPress={create}>+ Añadir el primer artículo</Button>
          </EmptyPanel>
        ) : (
          <EmptyPanel
            icon={fieldIcons.search}
            title="Sin resultados"
            description={
              zeroPriceOnly
                ? 'No hay artículos con precio cero que cumplan los filtros.'
                : 'Ningún artículo coincide con lo que has buscado.'
            }
          >
            <Button variant="outline" onPress={clearFilters}>
              Limpiar filtros
            </Button>
          </EmptyPanel>
        )
      ) : (
        <>
          <ul className="space-y-3 md:hidden">
            {pager.pageItems.map((item) => (
              <li
                key={item.id}
                className="border-border bg-card space-y-3 rounded-lg border p-4 shadow-(--ui-shadow-hairline)"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium break-words">{item.name}</p>
                    <p className="text-muted-foreground text-xs">
                      {[item.sku, item.category].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <p className="shrink-0 text-right font-semibold tabular-nums">
                    {item.unitPriceCents === null ? 'Sin precio' : formatEuros(item.unitPriceCents)}
                    <span className="text-muted-foreground block text-xs font-normal">
                      / {item.unit}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="neutral">{kindLabels[item.kind]}</Badge>
                  {procurement && item.kind === 'material' ? (
                    <Button
                      variant="outline"
                      isDisabled={!inventory.isSuccess}
                      onPress={() => setStockItem(item)}
                    >
                      Stock:{' '}
                      {inventory.data?.find((stock) => stock.catalog_item_id === item.id)
                        ?.quantity ?? 'Sin controlar'}
                    </Button>
                  ) : null}
                  <span className="flex-1" />
                  <RowActions
                    name={item.name}
                    onEdit={() => edit(item)}
                    onDelete={() => setToDelete(item)}
                  />
                </div>
              </li>
            ))}
          </ul>
          <Table containerClassName="max-md:hidden">
            <TableHeader>
              <TableRow>
                <TableColumnsHeader columns={columns} tableName="catálogo" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {pager.pageItems.map((item) => (
                <TableRow key={item.id}>
                  <TableColumnsCells
                    columns={columns}
                    cells={{
                      ...Object.fromEntries(
                        attributes.map((attribute) => [
                          attribute.id,
                          <TableCell key={attribute.id} className="max-w-60 break-words">
                            <CatalogAttributeCell item={item} attribute={attribute} />
                          </TableCell>,
                        ]),
                      ),
                      sku: <TableCell className="text-muted-foreground">{item.sku}</TableCell>,
                      name: (
                        <TableCell className="font-medium">
                          {item.name}
                          <div className="text-muted-foreground text-xs">{item.category}</div>
                        </TableCell>
                      ),
                      kind: (
                        <TableCell>
                          <Badge variant="neutral">{kindLabels[item.kind]}</Badge>
                        </TableCell>
                      ),
                      stock: (
                        <TableCell>
                          {item.kind === 'material' ? (
                            <Button
                              variant="outline"
                              isDisabled={!inventory.isSuccess}
                              onPress={() => setStockItem(item)}
                            >
                              {inventory.data?.find((stock) => stock.catalog_item_id === item.id)
                                ?.quantity ?? 'Sin controlar'}
                            </Button>
                          ) : (
                            '—'
                          )}
                        </TableCell>
                      ),
                      price: (
                        <TableCell className="text-right tabular-nums">
                          {item.unitPriceCents === null
                            ? 'Sin precio'
                            : `${formatEuros(item.unitPriceCents)} / ${item.unit}`}
                        </TableCell>
                      ),
                    }}
                  />
                  <TableRowActions
                    name={item.name}
                    onEdit={() => edit(item)}
                    onDelete={() => setToDelete(item)}
                  />
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
      <TablePagination controller={pager} noun="artículos" />

      {procurement && stockItem ? (
        <InventoryDialog
          item={stockItem}
          stock={inventory.data?.find((stock) => stock.catalog_item_id === stockItem.id)}
          onClose={() => setStockItem(null)}
        />
      ) : null}

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => {
          if (!open) setToDelete(null)
        }}
        title="¿Eliminar artículo?"
        description={
          toDelete
            ? `«${toDelete.name}» se quitará del catálogo. Los presupuestos ya creados no cambian.`
            : null
        }
        confirmLabel="Eliminar"
        destructive
        onConfirm={() => {
          if (!toDelete) return
          const id = toDelete.id
          updateTenantData((d) => ({ ...d, catalog: d.catalog.filter((i) => i.id !== id) }))
          setToDelete(null)
        }}
      />
    </div>
  )
}

function CatalogAttributeCell({
  item,
  attribute,
}: {
  item: CatalogItem
  attribute: CatalogAttribute
}) {
  const value = displayCatalogAttribute(item.customAttributes?.[attribute.id])
  if (attribute.type === 'url' && /^https?:\/\//i.test(value))
    return (
      <a className="text-primary underline" href={value} rel="noreferrer" target="_blank">
        Abrir enlace
      </a>
    )
  return value || '–'
}
