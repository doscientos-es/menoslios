import type { SupabaseClient } from '@supabase/supabase-js'

import type { CatalogItem } from '@/shared/domain/types'
import { catalogToRow } from '@/shared/store/supabase-mappers'

import type { CatalogAttribute } from '../domain/catalog-attributes'
import { catalogReferenceTaken } from '../domain/catalog-reference'

function checkError(error: { code?: string } | null) {
  if (error?.code === '40001')
    throw new Error('El catálogo cambió después de la vista previa. Vuelve a abrir la importación.')
  if (error?.code === 'P0402') throw new Error('Activa un plan para seguir editando el catálogo.')
  if (error?.code === '42501') throw new Error('No tienes permiso para modificar este catálogo.')
  if (error?.code === '23514')
    throw new Error('Hay atributos o datos no válidos. Revisa el artículo antes de reintentar.')
  if (error?.code === '23505') throw new Error(catalogReferenceTaken)
  if (error) throw new Error('No se pudo guardar. Comprueba el catálogo antes de reintentar.')
}

function catalogWriteRow(item: CatalogItem) {
  const values = catalogToRow(item)
  return {
    ...values,
    id: item.id,
    tenant_id: item.tenantId,
    ...(item.customAttributes === undefined ? {} : { custom_attributes: item.customAttributes }),
  }
}

export async function applyMappedCatalogImport(
  db: SupabaseClient,
  tenantId: string,
  operations: { item: CatalogItem; expectedRevision?: string; isUpdate: boolean }[],
) {
  const { error } = await db.rpc('apply_catalog_import', {
    p_tenant_id: tenantId,
    p_rows: operations.map(({ item, expectedRevision, isUpdate }) => ({
      ...catalogWriteRow(item),
      is_update: isUpdate,
      ...(expectedRevision ? { expected_revision: expectedRevision } : {}),
    })),
  })
  checkError(error)
}

export async function listCatalogAttributes(
  db: SupabaseClient,
  tenantId: string,
): Promise<CatalogAttribute[]> {
  const { data, error } = await db
    .from('catalog_attribute_definitions')
    .select('id, label, value_type')
    .eq('tenant_id', tenantId)
    .order('created_at')
    .order('id')
  if (error) throw new Error('No se pudieron cargar los atributos.')
  return (data ?? []).map(({ id, label, value_type }) => ({ id, label, type: value_type }))
}

export async function addCatalogAttribute(
  db: SupabaseClient,
  tenantId: string,
  label: string,
  type: CatalogAttribute['type'],
) {
  const { error } = await db
    .from('catalog_attribute_definitions')
    .insert({ tenant_id: tenantId, label, value_type: type })
  if (error?.code === '23505') throw new Error('Ya hay un atributo con ese nombre.')
  checkError(error)
}

export async function insertCatalogItems(
  db: SupabaseClient,
  items: CatalogItem[],
  retryById = false,
): Promise<void> {
  const table = db.from('catalog_items')
  const rows = items.map(catalogWriteRow)
  // A retried import uses the same IDs. Do not skip or overwrite on a reference conflict.
  const { error } = retryById
    ? await table.upsert(rows, { onConflict: 'id', ignoreDuplicates: true })
    : await table.insert(rows)
  checkError(error)
}

export async function updateCatalogItem(
  db: SupabaseClient,
  item: CatalogItem,
  previousSku: string,
): Promise<void> {
  const { id, tenant_id, ...values } = catalogWriteRow(item)
  const update = db
    .from('catalog_items')
    .update(values)
    .eq('tenant_id', tenant_id)
    .eq('id', id)
    .eq('sku', previousSku)
  if (item.catalogRevision) update.eq('updated_at', item.catalogRevision)
  const { data, error } = await update.select('id')
  checkError(error)
  if (!data?.length)
    throw new Error('El artículo ha cambiado o ya no se puede editar. Vuelve a abrirlo.')
}
