import { z } from 'zod'

export const supplierTaxRegimes = [
  { value: 'ordinary', label: 'IVA ordinario' },
  { value: 'exempt', label: 'Exenta' },
  { value: 'outside', label: 'No sujeta' },
  { value: 'reverse', label: 'Inversión del sujeto pasivo' },
  { value: 'eu', label: 'Adquisición intracomunitaria' },
  { value: 'import', label: 'Importación con documento de aduanas' },
] as const

const cents = z.number().int().safe()
export const supplierTaxRow = z.object({
  regime: z.enum(['ordinary', 'exempt', 'outside', 'reverse', 'eu', 'import']),
  rate: z.number(),
  baseCents: cents,
  vatCents: cents,
  deductibleCents: cents,
  withholdingCents: cents,
  surchargeCents: cents,
  reason: z.string().nullable(),
})
const sums = z.object({
  baseCents: cents,
  supportedCents: cents,
  selfAssessedCents: cents,
  customsVatCents: cents,
  deductibleCents: cents,
  economicCents: cents,
  grossCents: cents,
  payableCents: cents,
  withholdingCents: cents,
  surchargeCents: cents,
})
const state = z.enum(['recorded', 'review'])
export const supplierLedgerFiscalSchema = sums.extend({
  rows: supplierTaxRow.array(),
  taxPeriod: z.string(),
  taxState: state,
  country: z.string(),
})
export const supplierInvoiceFiscalSchema = sums.extend({
  document: sums,
  documentRows: supplierTaxRow.array(),
  adjustmentRows: supplierTaxRow.array(),
  taxState: state,
})
export type SupplierTaxRow = z.infer<typeof supplierTaxRow>
export type SupplierLedgerFiscal = z.infer<typeof supplierLedgerFiscalSchema>
