import { formLimits } from '@/shared/domain/form-limits'
import { normalizeHeader, type ImportSchema } from '@/shared/domain/table-import'
import type { Client } from '@/shared/domain/types'

import { clientIdentifierKeys } from '../domain/client-identifiers'
import type { ClientInput } from './client-actions'

export function clientKeys(clients: readonly Client[], tenantId: string) {
  const visible = clients.filter((client) => client.tenantId === tenantId)
  return {
    blocking: new Set(visible.flatMap((client) => clientImportSchema.duplicateKeys(client))),
    advisory: new Set(
      visible.flatMap((client) => clientIdentifierKeys(client).map(({ key }) => key)),
    ),
  }
}

/**
 * Type for an imported Excel sheet: the one named like the sheet («Constructoras» →
 * «Constructora»), ignoring case, accents and plurals; otherwise the first type.
 */
export function suggestClientType<T extends { label: string }>(
  sheet: string | null,
  types: readonly T[],
): T | undefined {
  const stem = (value: string) => normalizeHeader(value).replace(/(es|s|e)$/, '')
  const name = sheet ? stem(sheet) : ''
  return (name && types.find((type) => stem(type.label) === name)) || types[0]
}

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
// Same limits as the clients.billing_postal_code / billing_city columns.
const MAX_BILLING_POSTAL_CODE = 32
const MAX_BILLING_CITY = 160

/**
 * «Calle Mayor 1, 28013 Madrid (Madrid)»: street plus whatever of postal code, town and
 * province the file has. The province is left out when it repeats the town.
 */
export function fullAddress(street: string, postalCode: string, city: string, province: string) {
  const place = [postalCode, city].filter(Boolean).join(' ')
  const region =
    province && province.toLowerCase() !== city.toLowerCase()
      ? place
        ? `${place} (${province})`
        : province
      : place
  return [street.trim(), region].filter(Boolean).join(', ')
}

export const clientImportSchema: ImportSchema<ClientInput> = {
  singular: 'cliente',
  plural: 'clientes',
  columns: [
    {
      label: 'Nombre',
      aliases: ['Cliente', 'Nombre y apellidos'],
      required: true,
      hint: 'Nombre del cliente.',
      example: 'Marta Soler',
    },
    {
      label: 'NIF',
      aliases: ['CIF', 'NIF / CIF', 'DNI'],
      hint: 'Documento fiscal, sin espacios.',
      example: '12345678Z',
    },
    {
      label: 'Email',
      aliases: ['Correo'],
      hint: 'Un único correo válido.',
      example: 'marta@ejemplo.es',
    },
    {
      label: 'Teléfono',
      aliases: ['Telefono', 'Móvil', 'Movil'],
      hint: 'Con o sin prefijo.',
      example: '600123456',
    },
    {
      label: 'Dirección',
      aliases: ['Direccion', 'Obra'],
      hint: 'Dirección o ubicación de la obra.',
      example: 'Calle Mayor 1',
    },
    {
      label: 'Población',
      aliases: ['Localidad', 'Municipio', 'Ciudad'],
      hint: 'Opcional. Se guarda como localidad fiscal y se añade a la dirección.',
      example: 'Madrid',
    },
    {
      label: 'Provincia',
      hint: 'Opcional. Se añade al final de la dirección.',
      example: 'Madrid',
    },
    {
      label: 'C.P.',
      aliases: ['CP', 'Código postal', 'Cod. postal', 'Postal'],
      hint: 'Opcional. Se guarda como código postal fiscal y se añade a la dirección.',
      example: '28013',
    },
    {
      label: 'Notas',
      aliases: ['Observaciones'],
      hint: 'Texto libre.',
      example: 'Prefiere WhatsApp',
    },
  ],
  parse(row) {
    const name = row['Nombre'] ?? ''
    if (!name.trim()) return { ok: false, error: 'Falta el nombre.' }
    if (name.length > formLimits.clientName)
      return { ok: false, error: `El nombre supera ${formLimits.clientName} caracteres.` }
    const email = row['Email'] ?? ''
    if (email && !emailPattern.test(email)) return { ok: false, error: `Email no válido: ${email}` }
    if (email.length > formLimits.email)
      return { ok: false, error: `El email supera ${formLimits.email} caracteres.` }
    const taxId = (row['NIF'] ?? '').replace(/\s/g, '').toUpperCase()
    if (taxId.length > formLimits.taxId)
      return { ok: false, error: `El NIF supera ${formLimits.taxId} caracteres.` }
    const phone = row['Teléfono'] ?? ''
    if (phone.length > formLimits.phone)
      return { ok: false, error: `El teléfono supera ${formLimits.phone} caracteres.` }
    const city = (row['Población'] ?? '').trim()
    if (city.length > MAX_BILLING_CITY)
      return { ok: false, error: `La población supera ${MAX_BILLING_CITY} caracteres.` }
    const province = (row['Provincia'] ?? '').trim()
    // Excel turns 08300 into the number 8300: restore the leading zero of a Spanish code.
    const rawPostalCode = (row['C.P.'] ?? '').trim()
    const postalCode = /^\d{4}$/.test(rawPostalCode) ? `0${rawPostalCode}` : rawPostalCode
    if (postalCode.length > MAX_BILLING_POSTAL_CODE)
      return {
        ok: false,
        error: `El código postal supera ${MAX_BILLING_POSTAL_CODE} caracteres.`,
      }
    const address = fullAddress(row['Dirección'] ?? '', postalCode, city, province)
    if (address.length > formLimits.address)
      return { ok: false, error: `La dirección supera ${formLimits.address} caracteres.` }
    const notes = row['Notas'] ?? ''
    if (notes.length > formLimits.notes)
      return { ok: false, error: `Las notas superan ${formLimits.notes} caracteres.` }
    return {
      ok: true,
      value: {
        name: name.trim(),
        taxId,
        email,
        phone,
        address,
        notes,
        // There is no province field: it only goes in the address text.
        ...(postalCode ? { billingPostalCode: postalCode } : {}),
        ...(city ? { billingCity: city } : {}),
      },
    }
  },
  advisoryKeys: clientIdentifierKeys,
  duplicateKeys: (client) =>
    [
      client.taxId && `nif:${client.taxId}`,
      client.email && `email:${client.email.toLowerCase()}`,
    ].filter((key): key is string => Boolean(key)),
}
