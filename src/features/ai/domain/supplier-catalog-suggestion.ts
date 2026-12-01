import { z } from 'zod'

import { formLimits } from '../../../shared/domain/form-limits.js'

export const supplierCatalogLineLimit = 25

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
    supplier: z.literal('obramat').nullable(),
    lines: z.array(supplierCatalogLine).max(supplierCatalogLineLimit),
    truncated: z.boolean(),
  })
  .strict()
  .refine((value) => value.supplier !== null || (!value.lines.length && !value.truncated))

export type SupplierCatalogSuggestion = z.infer<typeof supplierCatalogSuggestionSchema>
