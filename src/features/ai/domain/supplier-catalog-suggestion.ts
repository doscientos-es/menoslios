import { z } from 'zod'

import { formLimits } from '../../../shared/domain/form-limits.js'

export const supplierCatalogLineLimit = 25
export const supplierCatalogSourceSchema = z.enum(['obramat', 'leroy-merlin'])
export type SupplierCatalogSource = z.infer<typeof supplierCatalogSourceSchema>

export const supplierCatalogSources = {
  obramat: {
    name: 'OBRAMAT',
    document: 'factura o presupuesto',
    help: 'https://www.obramat.es/sobre-obramat/novedades/area-de-clientes-obramat/',
  },
  'leroy-merlin': {
    name: 'Leroy Merlin',
    document: 'factura emitida por Leroy Merlin (no Marketplace)',
    help: 'https://www.leroymerlin.es/preguntas-frecuentes/opciones-de-pago/',
  },
} as const satisfies Record<SupplierCatalogSource, { name: string; document: string; help: string }>

const supplierCatalogLine = z
  .object({
    name: z.string().trim().min(1).max(formLimits.catalogName),
    reference: z.string().trim().min(1).max(formLimits.sku).nullable(),
    unit: z.string().trim().min(1).max(formLimits.unit).nullable(),
    netUnitCostCents: z.number().int().nonnegative().max(99_999_999_999).nullable(),
  })
  .strict()

export const supplierCatalogSuggestionSchema = z
  .object({
    supplier: supplierCatalogSourceSchema.nullable(),
    lines: z.array(supplierCatalogLine).max(supplierCatalogLineLimit),
    truncated: z.boolean(),
  })
  .strict()
  .refine((value) => value.supplier !== null || (!value.lines.length && !value.truncated))

export type SupplierCatalogSuggestion = z.infer<typeof supplierCatalogSuggestionSchema>
