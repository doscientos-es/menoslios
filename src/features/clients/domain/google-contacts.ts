import { z } from 'zod'

import { formLimits } from '@/shared/domain/form-limits'

import { clientIdentifierKeys } from './client-identifiers'

export const contactsSelectionLimit = 50
export const googleContactId = z.string().regex(/^people\/[\w-]{1,160}$/)
export const googleContact = z.object({
  id: googleContactId,
  name: z.string().max(formLimits.clientName),
  company: z.string().max(formLimits.clientName),
  email: z.string().max(formLimits.email),
  phone: z.string().max(formLimits.phone),
})
export type GoogleContact = z.infer<typeof googleContact>

export function matchesGoogleContact(contact: GoogleContact, query: string): boolean {
  const normalize = (value: string) =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase()
  const text = normalize([contact.name, contact.company, contact.email, contact.phone].join(' '))
  return normalize(query.trim())
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => text.includes(term))
}

export type GoogleContactsPreview = Array<
  GoogleContact & {
    clientName: string
    status: 'ready' | 'duplicate' | 'missing_name'
  }
>

type Identifiers = { email: string; phone: string }

function keys(contact: Identifiers) {
  return clientIdentifierKeys({ taxId: '', ...contact }).map(({ key }) => key)
}

export function previewGoogleContacts(
  selected: readonly GoogleContact[],
  existing: readonly Identifiers[],
): GoogleContactsPreview {
  const seen = new Set(existing.flatMap(keys))
  return selected.map((contact) => {
    const clientName = contact.company || contact.name
    const identifiers = keys(contact)
    const status = !clientName
      ? 'missing_name'
      : identifiers.some((key) => seen.has(key))
        ? 'duplicate'
        : 'ready'
    if (status === 'ready') for (const key of identifiers) seen.add(key)
    return { ...contact, clientName, status }
  })
}
