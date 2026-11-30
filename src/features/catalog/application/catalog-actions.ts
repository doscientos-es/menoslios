import type { CatalogItem } from '@/shared/domain/types'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { currentTenantData, refreshStore, synchronizeStoreSaves } from '@/shared/store/store'

import { insertCatalogItems, updateCatalogItem } from '../infrastructure/catalog-repository'

async function withCatalogWrite(tenantId: string, write: () => Promise<void>) {
  await synchronizeStoreSaves()
  if (currentTenantData()?.tenant.id !== tenantId)
    throw new Error('La empresa activa ha cambiado. Vuelve a abrir el catálogo.')
  await write()
  await refreshStore()
}

export function saveCatalogItems(tenantId: string, items: CatalogItem[], retryById = false) {
  return withCatalogWrite(tenantId, () => {
    if (!items.length || items.some((item) => item.tenantId !== tenantId))
      throw new Error('Revisa los artículos de la empresa activa.')
    return insertCatalogItems(createBrowserSupabaseClient(), items, retryById)
  })
}

export function saveCatalogItem(item: CatalogItem, previousSku?: string) {
  return previousSku === undefined
    ? saveCatalogItems(item.tenantId, [item])
    : withCatalogWrite(item.tenantId, () =>
        updateCatalogItem(createBrowserSupabaseClient(), item, previousSku),
      )
}
