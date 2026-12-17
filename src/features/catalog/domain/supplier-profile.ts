import { z } from 'zod'

import { formLimits } from '@/shared/domain/form-limits'

export const supplierProfileLimits = {
  contact_name: formLimits.clientName,
  legal_name: formLimits.clientName,
  tax_id: formLimits.taxId,
  fiscal_address: formLimits.address,
  fiscal_postcode: 20,
  fiscal_city: 100,
  fiscal_region: 100,
  fiscal_country: 100,
}

const optionalText = (max: number) => z.string().trim().max(max).default('')

export const supplierProfileSchema = z.object({
  contact_name: optionalText(supplierProfileLimits.contact_name),
  legal_name: optionalText(supplierProfileLimits.legal_name),
  tax_id: optionalText(supplierProfileLimits.tax_id),
  fiscal_address: optionalText(supplierProfileLimits.fiscal_address),
  fiscal_postcode: optionalText(supplierProfileLimits.fiscal_postcode),
  fiscal_city: optionalText(supplierProfileLimits.fiscal_city),
  fiscal_region: optionalText(supplierProfileLimits.fiscal_region),
  fiscal_country: optionalText(supplierProfileLimits.fiscal_country),
})

export type SupplierProfile = z.infer<typeof supplierProfileSchema>
