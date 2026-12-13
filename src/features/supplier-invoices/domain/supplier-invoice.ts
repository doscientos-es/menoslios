import { z } from 'zod'

import { parseLedgerVatBreakdown } from '@/shared/domain/ledger-vat'
import { parseOptionalUnitPrice } from '@/shared/domain/money'
import { todayInMadrid } from '@/shared/lib/date-range'

export const maxInvoiceCents = 99_999_999_999
const originalSchema = z.object({
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  path: z.string(),
  name: z.string().min(1).max(240),
})
const vatInputSchema = z.object({ rate: z.string(), base: z.string(), vat: z.string() })
const termInputSchema = z.object({ date: z.string(), amount: z.string() })
export const draftSchema = z.object({
  supplierId: z.string(),
  taxId: z.string(),
  number: z.string(),
  concept: z.string(),
  issueDate: z.string(),
  accountingDate: z.string(),
  projectId: z.string(),
  existingEntryId: z.string(),
  total: z.string(),
  taxes: z.array(vatInputSchema).min(1).max(20),
  terms: z.array(termInputSchema).min(1).max(36),
  original: originalSchema.nullable(),
  confirmed: z.boolean(),
})

export type InvoiceDraft = z.infer<typeof draftSchema>
export type InvoiceOriginal = z.infer<typeof originalSchema>

export function emptyDraft(projectId = ''): InvoiceDraft {
  const today = todayInMadrid()
  return {
    supplierId: '',
    taxId: '',
    number: '',
    concept: '',
    issueDate: today,
    accountingDate: today,
    projectId,
    existingEntryId: '',
    total: '',
    taxes: [{ rate: '', base: '', vat: '' }],
    terms: [{ date: today, amount: '' }],
    confirmed: false,
    original: null,
  }
}

export function getCents(input: string): number | null {
  const result = parseOptionalUnitPrice(input, maxInvoiceCents)
  return result.ok ? result.cents : null
}

function civilDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    value >= '1900-01-01' &&
    new Date(value).toJSON()?.slice(0, 10) === value
  )
}

export function registrationFromDraft(draft: InvoiceDraft) {
  const uuid = z.string().uuid()
  if (!draft.confirmed)
    throw new Error('Confirma que los datos y el tratamiento del IVA coinciden con la factura.')
  if (!uuid.safeParse(draft.supplierId).success) throw new Error('Selecciona el proveedor.')
  const taxId = draft.taxId
    .toUpperCase()
    .replace(/[\s.-]/g, '')
    .replace(/^ES(?=[A-Z0-9]{9}$)/, '')
  if (!/^[A-Z0-9]{9}$/.test(taxId)) throw new Error('Introduce un NIF español de nueve caracteres.')
  const number = draft.number.trim()
  const concept = draft.concept.trim()
  if (!number || number.length > 100 || !concept || concept.length > 200)
    throw new Error('Introduce el número de la factura y el concepto.')
  if (
    !civilDate(draft.issueDate) ||
    !civilDate(draft.accountingDate) ||
    draft.accountingDate < draft.issueDate
  )
    throw new Error('La fecha contable debe ser igual o posterior a la de emisión.')
  const totalCents = getCents(draft.total)
  if (!totalCents) throw new Error('Introduce el total de la factura en euros.')
  const taxes = parseLedgerVatBreakdown(draft.taxes, totalCents)
  if (
    !taxes ||
    new Set(taxes.map((tax) => tax.rate)).size !== taxes.length ||
    taxes.some(
      (tax) =>
        ![4, 10, 21].includes(tax.rate) ||
        !tax.baseCents ||
        !tax.vatCents ||
        Math.abs(tax.vatCents - Math.round((tax.baseCents * tax.rate) / 100)) > 1,
    )
  )
    throw new Error(
      'El desglose de IVA debe cuadrar con el total. Agrupa las bases por tipo de IVA.',
    )
  const terms = draft.terms.map((term) => {
    const amountCents = getCents(term.amount || (draft.terms.length === 1 ? draft.total : ''))
    if (!civilDate(term.date) || term.date < draft.issueDate || !amountCents)
      throw new Error('Revisa la fecha y el importe de los vencimientos.')
    return { date: term.date, amountCents }
  })
  if (terms.reduce((sum, term) => sum + term.amountCents, 0) !== totalCents)
    throw new Error('Los vencimientos deben sumar el total de la factura.')
  return {
    supplierId: draft.supplierId,
    taxId,
    number,
    concept,
    issueDate: draft.issueDate,
    accountingDate: draft.accountingDate,
    projectId: draft.projectId || null,
    existingEntryId: draft.existingEntryId || null,
    totalCents,
    taxes,
    terms,
    original: draft.original,
    taxTreatment: 'ordinary-eur' as const,
  }
}
