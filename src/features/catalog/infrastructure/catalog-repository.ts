import type { SupabaseClient } from '@supabase/supabase-js'

import type { CatalogItem } from '@/shared/domain/types'
import { catalogToRow } from '@/shared/store/supabase-mappers'

import { catalogReferenceTaken } from '../domain/catalog-reference'

function checkError(error: { code?: string } | null) {
  if (error?.code === '23505') throw new Error(catalogReferenceTaken)
  if (error) throw new Error('No se pudo guardar. Comprueba el catálogo antes de reintentar.')
}

export async function insertCatalogItems(
  db: SupabaseClient,
  items: CatalogItem[],
  retryById = false,
): Promise<void> {
  const table = db.from('catalog_items')
  const rows = items.map(catalogToRow)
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
  const { id, tenant_id, ...values } = catalogToRow(item)
  const { data, error } = await db
    .from('catalog_items')
    .update(values)
    .eq('tenant_id', tenant_id)
    .eq('id', id)
    .eq('sku', previousSku)
    .select('id')
  checkError(error)
  if (!data?.length)
    throw new Error(
      'La referencia ha cambiado o ya no se puede editar. Vuelve a abrir el artículo.',
    )
}
