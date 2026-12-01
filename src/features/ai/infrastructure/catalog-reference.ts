import type { SupabaseClient } from '@supabase/supabase-js'

import { catalogReferenceTaken } from '@/features/catalog'
import { formLimits } from '@/shared/domain/form-limits'

export type CatalogReferenceRecord = { id: string; name: string; sku: string; version: string }

export async function loadCatalogReferenceRecord(
  db: SupabaseClient,
  tenantId: string,
  catalogItemId: string,
): Promise<CatalogReferenceRecord> {
  const { data, error } = await db
    .from('catalog_items')
    .select('id,name,sku,updated_at')
    .eq('tenant_id', tenantId)
    .eq('id', catalogItemId)
    .maybeSingle()
  if (error || !data) throw new Error('No se pudo cargar el artículo del catálogo.')
  return { id: data.id, name: data.name, sku: data.sku, version: data.updated_at }
}

/** Only change the reference; the tenant and exact reviewed version remain part of the write. */
export async function saveCatalogReference(
  db: SupabaseClient,
  tenantId: string,
  item: CatalogReferenceRecord,
  reference: string,
) {
  const sku = reference.trim()
  if (!sku || sku.length > formLimits.sku) throw new Error('Introduce una referencia válida.')
  const { data, error } = await db
    .from('catalog_items')
    .update({ sku })
    .eq('tenant_id', tenantId)
    .eq('id', item.id)
    .eq('updated_at', item.version)
    .select('id')
  if (error?.code === '23505') throw new Error(catalogReferenceTaken)
  if (error)
    throw new Error(
      'No se pudo confirmar el cambio. Comprueba la referencia actual en el catálogo.',
    )
  if (!data?.length)
    throw new Error('El artículo ha cambiado o ya no se puede editar. Vuelve a revisarlo.')
}
