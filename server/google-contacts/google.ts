import { z } from 'zod'

import {
  googleContact,
  type GoogleContact,
} from '../../src/features/clients/domain/google-contacts'
import { formLimits } from '../../src/shared/domain/form-limits'
import { contactsFetch } from './safe-fetch'

export const contactsScope = 'https://www.googleapis.com/auth/contacts.readonly'
const peopleApi = 'https://people.googleapis.com'
const fields = 'names,organizations,emailAddresses,phoneNumbers'
const sources = 'READ_SOURCE_TYPE_CONTACT'

const meta = z.object({ primary: z.boolean().optional() }).optional()
const person = z.object({
  resourceName: z.string(),
  names: z.array(z.object({ displayName: z.string().optional(), metadata: meta })).optional(),
  organizations: z.array(z.object({ name: z.string().optional(), metadata: meta })).optional(),
  emailAddresses: z.array(z.object({ value: z.string().optional(), metadata: meta })).optional(),
  phoneNumbers: z.array(z.object({ value: z.string().optional(), metadata: meta })).optional(),
})
type Person = z.infer<typeof person>

function firstValue<T extends { metadata?: { primary?: boolean | undefined } | undefined }>(
  candidates: readonly T[] | undefined,
  get: (item: T) => string | undefined,
  accept: (value: string) => boolean,
) {
  const preferred = candidates?.find((item) => item.metadata?.primary)
  if (preferred) {
    const value = get(preferred)?.trim() ?? ''
    if (value && accept(value)) return value
  }
  for (const item of candidates ?? []) {
    const value = get(item)?.trim() ?? ''
    if (value && accept(value)) return value
  }
  return ''
}

function cleanText(value: string) {
  return Array.from(value).every((char) => {
    const code = char.charCodeAt(0)
    return code >= 32 && (code < 127 || code > 159)
  })
}

function textField(value: string) {
  return value.length <= formLimits.clientName && cleanText(value)
}

function parsePerson(value: unknown): GoogleContact | null {
  const parsed = person.safeParse(value)
  if (!parsed.success) return null
  const data: Person = parsed.data
  const contact = googleContact.safeParse({
    id: data.resourceName,
    name: firstValue(data.names, (v) => v.displayName, textField),
    company: firstValue(data.organizations, (v) => v.name, textField),
    email: firstValue(
      data.emailAddresses,
      (v) => v.value,
      (v) => v.length <= formLimits.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
    ),
    phone: firstValue(
      data.phoneNumbers,
      (v) => v.value,
      (v) => v.length <= formLimits.phone && /^\+?[\d().\s-]+$/.test(v) && cleanText(v),
    ),
  })
  return contact.success ? contact.data : null
}

export class ContactsUpstreamError extends Error {
  constructor(readonly status: number) {
    super('Google Contacts request failed')
  }
}

export function createGoogleContacts(fetcher: typeof fetch, accessToken: string) {
  async function get(path: string, params: URLSearchParams) {
    const url = new URL(path, peopleApi)
    url.search = params.toString()
    const response = await contactsFetch(fetcher, url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(8_000),
    })
    if (!response.ok) throw new ContactsUpstreamError(response.status)
    return (await response.json()) as unknown
  }

  // Search is prefix-based and Google limits it to 30 matches; full browsing uses a real page token.
  async function search(query: string) {
    const raw = await get(
      '/v1/people:searchContacts',
      new URLSearchParams({
        query,
        pageSize: '30',
        readMask: fields,
        sources,
      }),
    )
    const data = z
      .object({ results: z.array(z.object({ person: z.unknown() })).optional() })
      .parse(raw)
    return (data.results ?? []).map(({ person: value }) => parsePerson(value)).filter(nonNull)
  }

  return {
    async browse(pageToken?: string) {
      const params = new URLSearchParams({
        pageSize: '100',
        sortOrder: 'FIRST_NAME_ASCENDING',
        personFields: fields,
        sources,
      })
      if (pageToken) params.set('pageToken', pageToken)
      const raw = await get('/v1/people/me/connections', params)
      const data = z
        .object({
          connections: z.array(z.unknown()).optional(),
          nextPageToken: z.string().max(2048).optional(),
        })
        .parse(raw)
      return {
        contacts: (data.connections ?? []).map(parsePerson).filter(nonNull),
        nextPage: data.nextPageToken ?? null,
      }
    },
    search,
    async getSelection(ids: readonly string[]) {
      const params = new URLSearchParams({ personFields: fields, sources })
      for (const id of ids) params.append('resourceNames', id)
      const raw = await get('/v1/people:batchGet', params)
      const data = z
        .object({ responses: z.array(z.object({ person: z.unknown() })).optional() })
        .parse(raw)
      const contacts = new Map(
        (data.responses ?? [])
          .map(({ person: value }) => parsePerson(value))
          .filter(nonNull)
          .map((value) => [value.id, value]),
      )
      return ids.map((id) => contacts.get(id)).filter(nonNull)
    },
  }
}

function nonNull<T>(value: T | null | undefined): value is T {
  return value != null
}
