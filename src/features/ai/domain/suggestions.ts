import { z } from 'zod'

import type { Estimate, EstimateLine } from '@/shared/domain/types'

import { formLimits } from '../../../shared/domain/form-limits.js'
import { ledgerVatBreakdownSchema, type LedgerVatInput } from '../../../shared/domain/ledger-vat.js'
import { centsToInput, parseEuros } from '../../../shared/domain/money.js'

const optionalText = (max: number) => z.string().trim().min(1).max(max).nullable()
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`)
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
  })

/** Recognized materials on a purchase receipt; price is purchase cost, never sale price. */
export const receiptMaterialSuggestionSchema = z.object({
  name: z.string().trim().min(1).max(formLimits.catalogName),
  reference: z.string().trim().min(1).max(formLimits.sku).nullable(),
  unit: z.string().trim().min(1).max(formLimits.unit).nullable(),
  quantity: z.number().finite().positive().max(999999999.999).multipleOf(0.001).nullable(),
  netUnitCostCents: z
    .number()
    .int()
    .nonnegative()
    .max(formLimits.monetaryAmount * 100)
    .nullable(),
})
export const receiptMaterialsSuggestionSchema = z.array(receiptMaterialSuggestionSchema).max(25)
export type ReceiptMaterialSuggestion = z.infer<typeof receiptMaterialSuggestionSchema>

/** Unrecognized values are null, never guessed. Amount is the gross amount including VAT. */
export const receiptSuggestionSchema = z
  .object({
    date: date.nullable(),
    concept: optionalText(formLimits.ledgerConcept),
    category: optionalText(formLimits.ledgerCategory),
    issuerName: optionalText(200),
    issuerTaxId: optionalText(40),
    recipientName: optionalText(200),
    recipientTaxId: optionalText(40),
    documentNumber: optionalText(100),
    vatLines: ledgerVatBreakdownSchema.nullable(),
    materials: receiptMaterialsSuggestionSchema.optional(),
    grossCents: z
      .number()
      .int()
      .positive()
      .max(formLimits.monetaryAmount * 100)
      .nullable(),
    vatRate: z.number().finite().min(0).max(100).nullable(),
  })
  .strict()

export type ReceiptSuggestion = z.infer<typeof receiptSuggestionSchema>
export type ReceiptFields = {
  kind: 'income' | 'expense'
  date: string
  concept: string
  category: string
  amount: string
  vatRate: string
  counterpartyName: string
  counterpartyTaxId: string
  documentNumber: string
  vatLines: LedgerVatInput[]
}

/** Preserve user edits; an unknown VAT rate must be explicitly entered. */
export function applyReceiptSuggestion<T extends ReceiptFields>(
  form: T,
  suggestion: ReceiptSuggestion,
  edited: ReadonlySet<keyof ReceiptFields> = new Set(),
): T {
  const amount =
    edited.has('amount') || suggestion.grossCents === null
      ? form.amount
      : centsToInput(suggestion.grossCents)
  const lines = suggestion.vatLines
  const linesTotal = lines?.reduce((sum, line) => sum + line.baseCents + line.vatCents, 0)
  const applicable = lines && linesTotal === parseEuros(amount)
  return {
    ...form,
    date: edited.has('date') ? form.date : (suggestion.date ?? form.date),
    concept: edited.has('concept') ? form.concept : (suggestion.concept ?? form.concept),
    category: edited.has('category') ? form.category : (suggestion.category ?? form.category),
    amount,
    vatRate: edited.has('vatRate')
      ? form.vatRate
      : suggestion.vatRate === null || (lines !== null && !applicable)
        ? ''
        : String(suggestion.vatRate),
    counterpartyName: edited.has('counterpartyName')
      ? form.counterpartyName
      : ((form.kind === 'expense' ? suggestion.issuerName : suggestion.recipientName) ??
        form.counterpartyName),
    counterpartyTaxId: edited.has('counterpartyTaxId')
      ? form.counterpartyTaxId
      : ((form.kind === 'expense' ? suggestion.issuerTaxId : suggestion.recipientTaxId) ??
        form.counterpartyTaxId),
    documentNumber: edited.has('documentNumber')
      ? form.documentNumber
      : (suggestion.documentNumber ?? form.documentNumber),
    vatLines:
      edited.has('vatLines') || edited.has('vatRate')
        ? form.vatLines
        : applicable
          ? lines.map((line) => ({
              rate: String(line.rate),
              base: centsToInput(line.baseCents),
              vat: centsToInput(line.vatCents),
            }))
          : [],
  }
}

/** Remove values from the previous receipt without changing manually edited fields. */
export function resetReceiptAutofill<T extends ReceiptFields>(
  form: T,
  defaults: ReceiptFields,
  edited: ReadonlySet<keyof ReceiptFields>,
): T {
  return {
    ...form,
    date: edited.has('date') ? form.date : defaults.date,
    concept: edited.has('concept') ? form.concept : defaults.concept,
    category: edited.has('category') ? form.category : defaults.category,
    amount: edited.has('amount') ? form.amount : defaults.amount,
    vatRate: edited.has('vatRate') ? form.vatRate : defaults.vatRate,
    counterpartyName: edited.has('counterpartyName')
      ? form.counterpartyName
      : defaults.counterpartyName,
    counterpartyTaxId: edited.has('counterpartyTaxId')
      ? form.counterpartyTaxId
      : defaults.counterpartyTaxId,
    documentNumber: edited.has('documentNumber') ? form.documentNumber : defaults.documentNumber,
    vatLines: edited.has('vatLines') ? form.vatLines : defaults.vatLines,
  }
}

const estimateLineSuggestionSchema = z
  .object({
    description: optionalText(formLimits.estimateLineDescription),
    details: optionalText(formLimits.estimateLineDetails),
    kind: z.enum(['material', 'labor', 'other']).nullable(),
    unit: optionalText(formLimits.unit),
    quantity: z.number().finite().positive().max(formLimits.quantity).nullable(),
    unitPriceCents: z
      .number()
      .int()
      .nonnegative()
      .max(formLimits.monetaryAmount * 100)
      .nullable(),
  })
  .strict()

export const estimateSuggestionSchema = z
  .object({
    message: z.string().trim().min(1).max(4000),
    lines: z.array(estimateLineSuggestionSchema).max(50),
  })
  .strict()

export type EstimateSuggestion = z.infer<typeof estimateSuggestionSchema>

type CompleteLine = z.infer<typeof estimateLineSuggestionSchema> & {
  description: string
  kind: EstimateLine['kind']
  unit: string
  quantity: number
  unitPriceCents: number
}

export function isCompleteEstimateSuggestion(
  line: EstimateSuggestion['lines'][number],
): line is CompleteLine {
  return (
    line.description !== null &&
    line.kind !== null &&
    line.unit !== null &&
    line.quantity !== null &&
    line.unitPriceCents !== null
  )
}

/** Recover the short line title when the model puts the requested scope in its optional details. */
export function normalizeEstimateSuggestion(suggestion: EstimateSuggestion): EstimateSuggestion {
  return {
    ...suggestion,
    lines: suggestion.lines.map((line) => {
      if (!line.description) return line
      const title = line.description.trim()
      const details = line.details?.trim()
      if (title.length <= 50 || details === title) return line

      // A comma in 2,5 or a dot in a standard/model code is not a scope delimiter.
      const splitAt = title.search(/[,;:—–](?=\s)|\n/u)
      if (splitAt < 12 || splitAt > 80) return line
      const shortTitle = title.slice(0, splitAt).trim()
      const extraDetails = title.slice(splitAt + 1).trim()
      if (!shortTitle || !extraDetails) return line

      const hasSameScope =
        details?.startsWith(extraDetails) &&
        (details.length === extraDetails.length ||
          /^[\s.,;:!?]/u.test(details.slice(extraDetails.length)))
      const separator = /[.!?]$/u.test(extraDetails) ? ' ' : '. '
      const combinedDetails =
        !details || hasSameScope
          ? (details ?? extraDetails)
          : `${extraDetails}${separator}${details}`
      return combinedDetails.length <= formLimits.estimateLineDetails
        ? { ...line, description: shortTitle, details: combinedDetails }
        : line
    }),
  }
}

/** Browser-facing parser; provider tool schemas stay untransformed. */
export const normalizedEstimateSuggestionSchema = estimateSuggestionSchema.transform(
  normalizeEstimateSuggestion,
)

/** Append complete suggestions without replacing manually entered prices or inventing missing values. */
export function appendEstimateSuggestion(
  estimate: Estimate,
  suggestion: EstimateSuggestion,
  newId: () => string,
): { patch: Partial<Estimate>; incomplete: number } {
  const complete = suggestion.lines.filter(isCompleteEstimateSuggestion)
  const incomplete = suggestion.lines.length - complete.length
  const prices = estimate.sections?.filter((section) => section.type === 'prices') ?? []
  if (
    !complete.length ||
    estimate.lines.length + complete.length > 500 ||
    (estimate.documentFormat === 'sections' && prices.length !== 1)
  ) {
    return { patch: {}, incomplete }
  }
  const lines: EstimateLine[] = complete.map((line) => ({
    id: newId(),
    catalogItemId: null,
    description: line.description,
    ...(line.details === null ? {} : { details: line.details }),
    kind: line.kind,
    unit: line.unit,
    quantity: line.quantity,
    unitPriceCents: line.unitPriceCents,
    discountPercent: 0,
  }))
  return {
    patch: {
      lines: [...estimate.lines, ...lines],
      ...(estimate.documentFormat === 'sections'
        ? {
            sections: (estimate.sections ?? []).map((section) =>
              section.type === 'prices'
                ? { ...section, lineIds: [...section.lineIds, ...lines.map((line) => line.id)] }
                : section,
            ),
          }
        : {}),
    },
    incomplete,
  }
}
