import type { EstimateSignature } from '@/shared/domain/types'

import {
  callPublicEstimate,
  type PublicAction,
  type PublicEstimate,
  type PublicFiscalData,
  type PublicFiscalField,
  type PublicPendingInvoice,
  type PublicResult,
} from '../infrastructure/public-estimate-api'

export type {
  PublicEstimate,
  PublicFiscalData,
  PublicFiscalField,
  PublicPendingInvoice,
  PublicResult,
}

/** Loads the estimate behind a public link. */
export const loadPublicEstimate = (token: string): Promise<PublicResult> =>
  callPublicEstimate(token, 'view')

/** Records the client's answer. Accepting requires the client's name. */
export const respondToPublicEstimate = (
  token: string,
  action: Exclude<PublicAction, 'view' | 'request_changes'>,
  name: string,
  signature?: EstimateSignature,
  fiscal?: PublicFiscalData,
): Promise<PublicResult> =>
  callPublicEstimate(token, action, {
    name,
    ...(signature ? { signature } : {}),
    ...(action === 'accept' && fiscal ? { fiscal } : {}),
  })

/** Persists a customer change request without accepting or rejecting the estimate. */
export const requestPublicEstimateChanges = (
  token: string,
  name: string,
  message: string,
  operationId: string,
): Promise<PublicResult> =>
  callPublicEstimate(token, 'request_changes', { name, message, operationId })
