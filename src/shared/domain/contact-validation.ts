import { formLimits } from './form-limits'

/** Optional generic tax identifiers; deliberately does not apply a country checksum. */
export function isValidTaxIdentifier(value: string, maxLength: number = formLimits.taxId): boolean {
  const identifier = value.trim()
  return (
    !identifier ||
    (identifier.length <= maxLength && /^[A-Za-z0-9][A-Za-z0-9 .-]*[A-Za-z0-9]$/.test(identifier))
  )
}

/** Optional email validation that requires a complete, well-formed domain. */
export function isValidContactEmail(value: string): boolean {
  const email = value.trim()
  if (!email) return true
  if (email.length > formLimits.email || /\s/.test(email)) return false
  const separator = email.lastIndexOf('@')
  if (separator < 1 || email.indexOf('@') !== separator) return false
  const local = email.slice(0, separator)
  const domain = email.slice(separator + 1)
  if (local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..'))
    return false
  const labels = domain.split('.')
  const topLevelDomain = labels.at(-1)
  if (labels.length < 2 || !topLevelDomain || topLevelDomain.length < 2) return false
  return labels.every(
    (label) => label.length <= 63 && /^[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?$/u.test(label),
  )
}

/** Optional phone validation with explicit separators and a reasonable international length. */
export function isValidContactPhone(value: string): boolean {
  const input = value.trim()
  if (!input) return true
  if (
    input.length > formLimits.phone ||
    !/^\+?[0-9][0-9().\s-]*[0-9]$/.test(input) ||
    /\([^0-9\s.-]*\)|\([0-9\s.-]*\([^)]*\)/.test(input)
  )
    return false
  const withoutGroups = input.replace(/\([0-9\s.-]+\)/g, '')
  if (/[()]/.test(withoutGroups)) return false
  const digits = input.replace(/\D/g, '')
  const number = digits.startsWith('00') && !input.startsWith('+') ? digits.slice(2) : digits
  return number.length >= 9 && number.length <= 15
}
