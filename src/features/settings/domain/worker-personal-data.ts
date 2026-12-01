import { isValidContactPhone, isValidTaxIdentifier } from '@/shared/domain/contact-validation'

export const MAX_WORKER_FIELD_LENGTH = 40
export const MAX_WORKER_PHONE_LENGTH = 32

export function validWorkerDocumentId(value: string): boolean {
  const identifier = value.trim()
  return Boolean(identifier) && isValidTaxIdentifier(identifier, MAX_WORKER_FIELD_LENGTH)
}

export function validWorkerPhone(value: string): boolean {
  return isValidContactPhone(value)
}
