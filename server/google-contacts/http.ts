import { z } from 'zod'

import {
  contactsSelectionLimit,
  googleContactId,
  previewGoogleContacts,
} from '../../src/features/clients/domain/google-contacts'
import { contactsDatabase } from './database'
import { ContactsUpstreamError, createGoogleContacts } from './google'
import {
  clearContactsCookies,
  contactsApiPath,
  contactsCallbackPath,
  contactsConfig,
  finishContactsSession,
  readContactsSession,
  startContactsSession,
  type ContactsEnv,
} from './oauth'

const selection = z.array(googleContactId).min(1).max(contactsSelectionLimit)
const input = z
  .discriminatedUnion('action', [
    z.object({ action: z.literal('status') }),
    z.object({ action: z.literal('start'), returnTo: z.enum(['clients', 'settings']).optional() }),
    z.object({ action: z.literal('close') }),
    z.object({ action: z.literal('browse'), page: z.string().min(1).max(2048).optional() }),
    z.object({ action: z.literal('search'), query: z.string().trim().min(1).max(120) }),
    z.object({ action: z.literal('preview'), ids: selection }),
    z.object({
      action: z.literal('commit'),
      ids: selection,
      snapshot: z.string().regex(/^[\da-f]{64}$/),
    }),
  ])
  .and(z.object({ tenantId: z.string().uuid() }))

async function requestBody(request: Request) {
  if (request.headers.get('Content-Type')?.split(';')[0]?.trim() !== 'application/json') return null
  const reader = request.body?.getReader()
  if (!reader) return null
  const decoder = new TextDecoder()
  const limit = 16_384
  let size = 0
  let body = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) {
        await reader.cancel()
        return null
      }
      body += decoder.decode(value, { stream: true })
    }
    return input.safeParse(JSON.parse(body + decoder.decode()))
  } catch {
    return null
  } finally {
    reader.releaseLock()
  }
}

async function snapshotId(rows: unknown, kind: string) {
  const raw = new TextEncoder().encode(JSON.stringify({ rows, kind }))
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', raw)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}

export async function googleContactsApi(request: Request, env: ContactsEnv, fetcher = fetch) {
  const url = new URL(request.url)
  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  })
  const reply = (status: number, body: object) => Response.json(body, { status, headers })
  const config = await contactsConfig(env)

  if (url.pathname === contactsCallbackPath) {
    if (request.method !== 'GET') return reply(405, { error: 'method_not_allowed' })
    if (!config) return reply(404, { error: 'not_configured' })
    if (url.origin !== config.origin) return reply(403, { error: 'forbidden' })
    const result = await finishContactsSession(request, config, headers, fetcher).catch(() => ({
      connected: false,
      returnTo: 'settings' as const,
    }))
    const target = new URL(
      result.returnTo === 'clients' ? '/clientes' : '/ajustes?tab=integraciones',
      config.origin,
    )
    target.searchParams.set('contacts', result.connected ? 'importar' : 'error')
    headers.set('Location', target.href)
    return new Response(null, { status: 303, headers })
  }

  if (url.pathname !== `${contactsApiPath}session`) return reply(404, { error: 'not_found' })
  if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' })
  const payload = await requestBody(request)
  if (!payload?.success) return reply(400, { error: 'invalid_input' })
  const { tenantId, action } = payload.data
  if (!config)
    return action === 'status'
      ? reply(200, { enabled: false, connected: false })
      : reply(404, { error: 'not_configured' })
  if (url.origin !== config.origin || request.headers.get('Origin') !== config.origin)
    return reply(403, { error: 'forbidden' })
  const jwt = /^Bearer ([^\s]{1,8192})$/.exec(request.headers.get('Authorization') ?? '')?.[1]
  if (!jwt) return reply(401, { error: 'unauthorized' })

  try {
    const db = contactsDatabase(env, jwt, fetcher)
    const userId = await db.user()
    if (!userId) return reply(401, { error: 'unauthorized' })
    if (!(await db.canImport(tenantId))) return reply(403, { error: 'forbidden' })
    const who = { tenantId, userId }
    if (action === 'start')
      return reply(200, {
        url: await startContactsSession(who, config, headers, payload.data.returnTo),
      })
    const token = await readContactsSession(request, config, who)
    if (action === 'status') return reply(200, { enabled: true, connected: Boolean(token) })
    if (action === 'close') {
      if (token) clearContactsCookies(headers)
      return reply(200, { closed: true })
    }
    if (!token) return reply(409, { error: 'session_expired' })

    const service = createGoogleContacts(fetcher, token)
    if (action === 'browse') {
      // Warm Google's transient prefix-search index on opening this user-initiated picker.
      const [page] = await Promise.all([
        service.browse(payload.data.page),
        payload.data.page ? null : service.search('').catch(() => null),
      ])
      return reply(200, page)
    }
    if (action === 'search')
      return reply(200, { contacts: await service.search(payload.data.query), nextPage: null })

    const ids = [...new Set(payload.data.ids)]
    const [selected, existing, kind] = await Promise.all([
      service.getSelection(ids),
      db.identifiers(tenantId),
      db.defaultKind(tenantId),
    ])
    if (!kind) return reply(409, { error: 'no_client_types' })
    if (selected.length !== ids.length) return reply(409, { error: 'selection_missing' })
    const rows = previewGoogleContacts(selected, existing)
    const snapshot = await snapshotId(rows, kind)
    if (action === 'preview') return reply(200, { rows, snapshot })
    if (snapshot !== payload.data.snapshot) return reply(409, { error: 'preview_changed' })
    const created = await db.write(tenantId, rows, kind)
    clearContactsCookies(headers)
    return reply(200, { created })
  } catch (error) {
    if (error instanceof ContactsUpstreamError && error.status === 401) {
      clearContactsCookies(headers)
      return reply(409, { error: 'session_expired' })
    }
    if (error instanceof ContactsUpstreamError && error.status === 429)
      return reply(429, { error: 'google_busy' })
    if (error instanceof ContactsUpstreamError && error.status === 403)
      return reply(403, { error: 'google_blocked' })
    // Never emit provider response bodies, credentials, contact IDs, or contact details in logs.
    return reply(503, { error: 'unavailable' })
  }
}
