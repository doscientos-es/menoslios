type ClientIdentifiers = { taxId: string; email: string; phone: string }

function normalizeTaxId(value: string) {
  const compact = value.toUpperCase().replace(/[\s.-]/g, '')
  return /^[A-Z0-9]{8,32}$/.test(compact) ? compact : ''
}

function normalizeEmail(value: string) {
  const compact = value.trim().normalize('NFC').toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(compact) ? compact : ''
}

function normalizePhone(value: string) {
  const input = value.trim()
  if (!/^\+?[0-9().\s-]+$/.test(input)) return ''
  const digits = input.replace(/\D/g, '')
  const international = input.startsWith('+') || digits.startsWith('00')
  const number = !input.startsWith('+') && international ? digits.slice(2) : digits
  if (number.length < 9 || number.length > 15) return ''
  // Match a Spanish national number with its explicitly written country code.
  if (international && /^34[6789]\d{8}$/.test(number)) return number.slice(2)
  return international ? `+${number}` : number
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
