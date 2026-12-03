import type { CatalogItem } from '@/shared/domain/types'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { currentTenantData, refreshStore, synchronizeStoreSaves } from '@/shared/store/store'

import type { CatalogAttribute } from '../domain/catalog-attributes'
import {
  addCatalogAttribute,
  applyMappedCatalogImport,
  insertCatalogItems,
  listCatalogAttributes,
  updateCatalogItem,
} from '../infrastructure/catalog-repository'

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

export function readCatalogAttributes(tenantId: string) {
  return listCatalogAttributes(createBrowserSupabaseClient(), tenantId)
}

export async function createCatalogAttribute(
  tenantId: string,
  label: string,
  type: CatalogAttribute['type'],
) {
  if (currentTenantData()?.tenant.id !== tenantId)
    throw new Error('La empresa activa ha cambiado. Vuelve a abrir el catálogo.')
  await addCatalogAttribute(createBrowserSupabaseClient(), tenantId, label, type)
}

export function saveMappedCatalogImport(
  tenantId: string,
  operations: { item: CatalogItem; expectedRevision?: string; isUpdate: boolean }[],
) {
  return withCatalogWrite(tenantId, () => {
    if (!operations.length || operations.some(({ item }) => item.tenantId !== tenantId))
      throw new Error('Revisa los artículos de la empresa activa.')
    return applyMappedCatalogImport(createBrowserSupabaseClient(), tenantId, operations)
  })
}

export function saveCatalogItem(item: CatalogItem, previousSku?: string) {
  return previousSku === undefined
    ? saveCatalogItems(item.tenantId, [item])
    : withCatalogWrite(item.tenantId, () =>
        updateCatalogItem(createBrowserSupabaseClient(), item, previousSku),
      )
}
