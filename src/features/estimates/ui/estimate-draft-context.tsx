import { createContext, useContext } from 'react'

import type { Estimate } from '@/shared/domain/types'

import { patchEstimate } from '../application/estimate-actions'
import type { NewEstimateField } from '../domain/new-estimate'

type EstimateDraft = {
  estimate: Estimate
  patch: typeof patchEstimate
  busy: boolean
  submitted: boolean
  fromProposal?: boolean
  error: string | null
  /** Per-field problems, filled once the user tries to create the estimate. */
  issues?: Partial<Record<NewEstimateField, string>>
}

const EstimateDraftContext = createContext<EstimateDraft | null>(null)

export const EstimateDraftProvider = EstimateDraftContext.Provider
export const useEstimateDraft = () => useContext(EstimateDraftContext)

/** Error to show under a field of the new-estimate form, if any. */
export function useEstimateFieldError(field: NewEstimateField): string | undefined {
  return useContext(EstimateDraftContext)?.issues?.[field]
}

/** Marks a block so a failed submit can scroll to and focus it. */
export function estimateFieldAnchor(field: NewEstimateField) {
  return { 'data-estimate-field': field }
}

/** Existing estimates persist immediately; new estimates only update their local form. */
export function usePatchEstimate(): typeof patchEstimate {
  return useEstimateDraft()?.patch ?? patchEstimate
}
