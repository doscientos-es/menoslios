import {
  appendEstimateSuggestion,
  isCompleteEstimateSuggestion,
  type EstimateDraftProposal,
  type EstimateSuggestion,
} from '@/features/ai'
import { quantityDecimals } from '@/shared/domain/estimate'
import { formLimits } from '@/shared/domain/form-limits'
import { centsToInput, parseEuros } from '@/shared/domain/money'
import type { Client, Estimate } from '@/shared/domain/types'

type SuggestedLine = EstimateSuggestion['lines'][number]

export function seedEstimateProposal(
  estimate: Estimate,
  proposal: EstimateDraftProposal,
  clients: readonly Client[],
  newId: () => string,
): { draft: Estimate; pendingLines: SuggestedLine[] } {
  const client = clients.find(
    (candidate) =>
      candidate.id === proposal.clientId &&
      candidate.tenantId === estimate.tenantId &&
      !candidate.archivedAt,
  )
  const { patch } = appendEstimateSuggestion(estimate, proposal.suggestion, newId)
  return {
    draft: {
      ...estimate,
      ...patch,
      title: proposal.title?.trim() ?? '',
      clientId: client?.id ?? '',
    },
    pendingLines: proposal.suggestion.lines.filter((line) => !isCompleteEstimateSuggestion(line)),
  }
}

export function editableProposedLine(line: SuggestedLine) {
  return {
    description: line.description ?? '',
    unit: line.unit ?? '',
    kind: line.kind,
    details: line.details,
    quantity: line.quantity === null ? '' : String(line.quantity).replace('.', ','),
    price: line.unitPriceCents === null ? '' : centsToInput(line.unitPriceCents),
  }
}

export type EditableProposedLine = ReturnType<typeof editableProposedLine>

/** Invalid/blank fields stay missing. A zero price only comes from explicit input. */
export function validatedProposedLine(input: EditableProposedLine): SuggestedLine | null {
  const { kind, details } = input
  const description = input.description.trim()
  const unit = input.unit.trim()
  const quantityText = input.quantity.trim()
  const price = input.price.trim()
  if (
    !description ||
    description.length > formLimits.estimateLineDescription ||
    !unit ||
    unit.length > formLimits.unit ||
    !kind ||
    !(quantityDecimals(unit) ? /^\d+(?:[.,]\d{1,2})?$/ : /^\d+$/).test(quantityText) ||
    !/^\d+(?:[.,]\d{1,2})?$/.test(price)
  )
    return null

  const quantity = Number(quantityText.replace(',', '.'))
  const unitPriceCents = parseEuros(price)
  if (
    !Number.isFinite(quantity) ||
    quantity <= 0 ||
    quantity > formLimits.quantity ||
    !Number.isSafeInteger(unitPriceCents) ||
    unitPriceCents < 0 ||
    unitPriceCents > formLimits.monetaryAmount * 100
  )
    return null

  return { description, unit, kind, details, quantity, unitPriceCents }
}
