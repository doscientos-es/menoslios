import { z } from 'zod'

import { parseOptionalUnitPrice } from '@/shared/domain/money'
import { supplierTaxRow } from '@/shared/domain/supplier-tax'
import { todayInMadrid } from '@/shared/lib/date-range'

export const maxInvoiceCents = 99_999_999_999
const originalSchema = z.object({
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  path: z.string(),
  name: z.string().min(1).max(240),
})
const regime = supplierTaxRow.shape.regime
const vatInputSchema = z.object({
  regime: regime.default('ordinary'),
  rate: z.string(),
  base: z.string(),
  vat: z.string(),
  deduction: z.string().default('100'),
  withholding: z.string().default(''),
  surcharge: z.string().default(''),
  reason: z.string().default(''),
})
const lineInputSchema = z.object({
  description: z.string().max(200),
  reference: z.string().max(60),
  unit: z.string().max(40),
  quantity: z.string(),
  unitPrice: z.string(),
  discount: z.string(),
  rounding: z.string(),
  vat: z.string(),
  rate: z.string(),
  regime,
  catalogId: z.string(),
})
const termInputSchema = z.object({ date: z.string(), amount: z.string() })
export const draftSchema = z.object({
  supplierId: z.string(),
  taxId: z.string(),
  taxCountry: z.string().default('ES'),
  number: z.string(),
  concept: z.string(),
  category: z.string().default(''),
  issueDate: z.string(),
  accountingDate: z.string(),
  operationDate: z.string().default(''),
  receivedDate: z.string().default(''),
  taxPeriod: z.string().default(''),
  projectId: z.string(),
  existingEntryId: z.string(),
  reviewedHistoricExport: z.boolean().default(false),
  total: z.string(),
  documentType: z.enum(['ordinary', 'simplified', 'difference', 'replacement']).default('ordinary'),
  originalIds: z.array(z.string().uuid()).max(30).default([]),
  reason: z.string().default(''),
  cashBasis: z.boolean().default(false),
  capitalGood: z.boolean().default(false),
  source: z.enum(['manual', 'ocr', 'import']).default('manual'),
  taxes: z.array(vatInputSchema).min(1).max(30),
  terms: z.array(termInputSchema).max(36),
  lines: z.array(lineInputSchema).max(160).default([]),
  original: originalSchema.nullable(),
  confirmed: z.boolean(),
})

export type InvoiceDraft = z.infer<typeof draftSchema>
export type InvoiceOriginal = z.infer<typeof originalSchema>
export type FiscalInput = z.infer<typeof vatInputSchema>
export type InvoiceLineInput = z.infer<typeof lineInputSchema>
export const blankTax: FiscalInput = {
  regime: 'ordinary',
  rate: '',
  base: '',
  vat: '',
  deduction: '100',
  surcharge: '',
  withholding: '',
  reason: '',
}
export const blankLine: InvoiceLineInput = {
  description: '',
  reference: '',
  unit: '',
  quantity: '1',
  unitPrice: '',
  discount: '0',
  rounding: '',
  vat: '',
  rate: '',
  regime: 'ordinary',
  catalogId: '',
}

export function emptyDraft(projectId = ''): InvoiceDraft {
  const today = todayInMadrid()
  return draftSchema.parse({
    supplierId: '',
    taxId: '',
    number: '',
    concept: '',
    issueDate: today,
    accountingDate: today,
    projectId,
    existingEntryId: '',
    total: '',
    taxes: [blankTax],
    terms: [{ date: today, amount: '' }],
    confirmed: false,
    original: null,
  })
}

export function getCents(input: string): number | null {
  const result = parseOptionalUnitPrice(input, maxInvoiceCents)
  return result.ok ? result.cents : null
}

function signedCents(input: string) {
  const sign = input.trim().startsWith('-') ? -1 : 1
  const cents = getCents(input.trim().replace(/^-/, ''))
  return cents === null ? null : sign * cents
}

function optionalCents(input: string) {
  return input.trim() ? signedCents(input) : 0
}

export function normalizeTaxId(country: string, value: string) {
  const id = value.toUpperCase().replace(/[\s.-]/g, '')
  return country === 'ES' ? id.replace(/^ES(?=[A-Z0-9]{9}$)/, '') : id
}

function civilDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    value >= '1900-01-01' &&
    new Date(value).toJSON()?.slice(0, 10) === value
  )
}

const rounded = (value: number) => Math.sign(value) * Math.round(Math.abs(value) + 1e-10)

function decimal(value: string) {
  const text = value.trim().replace(',', '.')
  return /^-?\d+(?:\.\d{1,5})?$/.test(text) ? Number(text) : Number.NaN
}

export function amountsFromDraft(rows: FiscalInput[]) {
  return rows.map(({ regime, rate, base, vat, deduction, surcharge, withholding, reason }) => {
    const untaxed = regime === 'exempt' || regime === 'outside'
    const baseCents = signedCents(base)
    const vatCents = untaxed ? 0 : signedCents(vat)
    const pct = untaxed ? 0 : decimal(deduction)
    if (baseCents === null || vatCents === null || !Number.isFinite(pct) || pct < 0 || pct > 100)
      throw new Error('Revisa la base, la cuota y el porcentaje deducible.')
    return supplierTaxRow.parse({
      regime,
      rate: untaxed ? 0 : decimal(rate),
      baseCents,
      vatCents,
      deductibleCents: rounded((vatCents * pct) / 100),
      surchargeCents: optionalCents(surcharge),
      withholdingCents: optionalCents(withholding),
      reason: reason.trim() || null,
    })
  })
}

function linesFromDraft(rows: InvoiceLineInput[]) {
  return rows.map((row) => {
    const quantity = decimal(row.quantity)
    const unitCents = decimal(row.unitPrice) * 100
    const discountPercent = decimal(row.discount)
    const roundingCents = optionalCents(row.rounding)
    const vatCents = optionalCents(row.vat)
    const rate = row.regime === 'exempt' || row.regime === 'outside' ? 0 : decimal(row.rate)
    if (
      !row.description.trim() ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      !Number.isFinite(unitCents) ||
      !Number.isFinite(discountPercent) ||
      discountPercent < 0 ||
      discountPercent > 100 ||
      roundingCents === null ||
      Math.abs(roundingCents) > 1 ||
      vatCents === null ||
      !Number.isFinite(rate)
    )
      throw new Error('Revisa la descripción, unidad, descuento e importe de cada línea.')
    return {
      description: row.description.trim(),
      reference: row.reference,
      unit: row.unit,
      quantity,
      unitCents,
      discountPercent,
      roundingCents,
      vatCents,
      rate,
      regime: row.regime,
      catalogId: row.catalogId || null,
      baseCents: rounded((quantity * unitCents * (100 - discountPercent)) / 100) + roundingCents,
    }
  })
}

export function registrationFromDraft(draft: InvoiceDraft) {
  if (!draft.confirmed) throw new Error('Confirma que los datos coinciden con la factura.')
  if (!z.string().uuid().safeParse(draft.supplierId).success)
    throw new Error('Selecciona el proveedor.')
  const taxCountry = draft.taxCountry.trim().toUpperCase()
  const taxId = normalizeTaxId(taxCountry, draft.taxId)
  if (
    !/^[A-Z]{2}$/.test(taxCountry) ||
    !/^[A-Z0-9]{2,40}$/.test(taxId) ||
    (taxCountry === 'ES' && taxId.length !== 9)
  )
    throw new Error('Revisa el país y el número de identificación fiscal.')
  const number = draft.number.trim()
  const concept = draft.concept.trim()
  if (!number || number.length > 100 || !concept || concept.length > 200)
    throw new Error('Introduce el número de la factura y el concepto.')
  const receivedDate = draft.receivedDate || draft.accountingDate
  const taxPeriod = draft.taxPeriod || draft.accountingDate.slice(0, 7)
  if (
    !civilDate(draft.issueDate) ||
    !civilDate(draft.accountingDate) ||
    !civilDate(receivedDate) ||
    draft.accountingDate < draft.issueDate ||
    receivedDate < draft.issueDate ||
    (draft.operationDate && !civilDate(draft.operationDate)) ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(taxPeriod)
  )
    throw new Error('Revisa las fechas del documento y el periodo fiscal.')
  if (
    ['difference', 'replacement'].includes(draft.documentType) &&
    (!draft.originalIds.length || !draft.reason.trim())
  )
    throw new Error('Selecciona los originales e indica el motivo de la rectificación.')
  const documentPayableCents = signedCents(draft.total)
  if (documentPayableCents === null) throw new Error('Introduce el total del documento en euros.')
  const taxes = amountsFromDraft(draft.taxes)
  const calculated = taxes.reduce(
    (sum, tax) =>
      sum +
      tax.baseCents +
      (tax.regime === 'ordinary' ? tax.vatCents : 0) +
      tax.surchargeCents -
      tax.withholdingCents,
    0,
  )
  if (calculated !== documentPayableCents)
    throw new Error('Los impuestos deben cuadrar con el total a pagar al proveedor.')
  const isReplacement = draft.documentType === 'replacement'
  const terms = draft.terms.flatMap((term) => {
    const amount =
      term.amount ||
      (!isReplacement && draft.terms.length === 1 && calculated > 0 ? draft.total : '')
    if (!amount.trim() && (isReplacement || calculated <= 0)) return []
    const amountCents = getCents(amount)
    if (!civilDate(term.date) || term.date < draft.issueDate || !amountCents)
      throw new Error('Revisa la fecha y el importe de los vencimientos.')
    return [{ date: term.date, amountCents }]
  })
  if (
    !isReplacement &&
    terms.reduce((sum, term) => sum + term.amountCents, 0) !== Math.max(0, calculated)
  )
    throw new Error('Los vencimientos deben sumar el saldo exigible.')
  return {
    supplierId: draft.supplierId,
    taxCountry,
    taxId,
    number,
    concept,
    issueDate: draft.issueDate,
    accountingDate: draft.accountingDate,
    operationDate: draft.operationDate,
    receivedDate,
    taxPeriod,
    projectId: draft.projectId || null,
    existingEntryId: draft.existingEntryId || null,
    reviewedHistoricExport: draft.reviewedHistoricExport,
    documentPayableCents,
    category: draft.category.trim(),
    documentType: draft.documentType,
    originalIds: draft.originalIds,
    reason: draft.reason.trim(),
    source: draft.source,
    cashBasis: draft.cashBasis,
    capitalGood: draft.capitalGood,
    taxes,
    terms,
    lines: linesFromDraft(draft.lines),
    original: draft.original,
    confirmed: draft.confirmed,
    currency: 'EUR',
  }
}
