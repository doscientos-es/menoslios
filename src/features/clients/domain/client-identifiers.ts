import {
  isValidContactEmail,
  isValidContactPhone,
  isValidTaxIdentifier,
} from '@/shared/domain/contact-validation'

type ClientIdentifiers = { taxId: string; email: string; phone: string }

export type ClientIdentifierErrors = Partial<Record<keyof ClientIdentifiers, string>>

function normalizeTaxId(value: string) {
  if (!isValidTaxIdentifier(value) || !value.trim()) return ''
  return value.toUpperCase().replace(/[\s.-]/g, '')
}

function normalizeEmail(value: string) {
  const compact = value.trim().normalize('NFC').toLowerCase()
  return isValidContactEmail(compact) ? compact : ''
}

function normalizePhone(value: string) {
  const input = value.trim()
  if (!isValidContactPhone(input)) return ''
  const digits = input.replace(/\D/g, '')
  const international = input.startsWith('+') || digits.startsWith('00')
  const number = !input.startsWith('+') && international ? digits.slice(2) : digits
  if (number.length < 9 || number.length > 15) return ''
  // Match a Spanish national number with its explicitly written country code.
  if (international && /^34[6789]\d{8}$/.test(number)) return number.slice(2)
  return international ? `+${number}` : number
}

/** Shared, permissive validation for optional client identifiers across entry points. */
export function validateClientIdentifiers({ taxId, email, phone }: ClientIdentifiers) {
  const errors: ClientIdentifierErrors = {}
  if (!isValidTaxIdentifier(taxId))
    errors.taxId = 'Usa entre 2 y 32 letras o números; se permiten espacios, puntos y guiones.'
  if (!isValidContactPhone(phone))
    errors.phone =
      'Escribe un teléfono válido de 9 a 15 dígitos; admite prefijo +, espacios, paréntesis y guiones.'
  if (!isValidContactEmail(email))
    errors.email = 'Escribe un correo válido con un dominio completo.'
  return errors
}

export function clientIdentifierKeys({ taxId, email, phone }: ClientIdentifiers) {
  const values = [
    [normalizeTaxId(taxId), 'nif', 'mismo NIF/CIF'],
    [normalizeEmail(email), 'email', 'mismo email'],
    [normalizePhone(phone), 'phone', 'mismo teléfono'],
  ] as const
  return values.flatMap(([value, field, label]) =>
    value ? [{ key: `${field}:${value}`, label }] : [],
  )
}
