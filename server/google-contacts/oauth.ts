import { z } from 'zod'

import { contactsScope } from './google'
import { contactsFetch } from './safe-fetch'

export const contactsApiPath = '/api/google-contacts/'
export const contactsCallbackPath = `${contactsApiPath}callback`
const stateName = '__Secure-ml-contacts-state'
const accessName = '__Secure-ml-contacts-import'
const stateLifetime = 600
const accessLifetime = 900
const urlSafe = /^[A-Za-z0-9_-]+$/

const actor = z.object({ tenantId: z.string().uuid(), userId: z.string().uuid() })
export type ContactsActor = z.infer<typeof actor>
const statePayload = actor.extend({
  state: z.string().length(43).regex(urlSafe),
  verifier: z.string().length(43).regex(urlSafe),
  expires: z.number().int(),
  returnTo: z.enum(['clients', 'settings']).default('settings'),
})
const accessPayload = actor.extend({
  token: z
    .string()
    .min(1)
    .max(1800)
    .regex(/^[\x21-\x7e]+$/),
  expires: z.number().int(),
})
type Tagged = { expires: number }
export type ContactsEnv = {
  APP_URL?: string
  GOOGLE_CONTACTS_ENABLED?: string
  GOOGLE_CONTACTS_CLIENT_ID?: string
  GOOGLE_CONTACTS_CLIENT_SECRET?: string
  GOOGLE_CONTACTS_SESSION_KEY?: string
  SUPABASE_URL?: string
  VITE_SUPABASE_URL?: string
  VITE_SUPABASE_PUBLISHABLE_KEY?: string
}
type Configuration = { origin: string; clientId: string; clientSecret: string; key: CryptoKey }

function encode(array: Uint8Array<ArrayBufferLike>) {
  return btoa(String.fromCharCode(...array))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

function decode(input: string) {
  return Uint8Array.from(atob(input.replace(/-/g, '+').replace(/_/g, '/')), (char) =>
    char.charCodeAt(0),
  )
}

export async function contactsConfig(env: ContactsEnv): Promise<Configuration | null> {
  if (env.GOOGLE_CONTACTS_ENABLED !== 'true') return null
  try {
    const url = new URL(env.APP_URL ?? '')
    const clientId = env.GOOGLE_CONTACTS_CLIENT_ID
    const clientSecret = env.GOOGLE_CONTACTS_CLIENT_SECRET
    const keyText = env.GOOGLE_CONTACTS_SESSION_KEY
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.href !== url.origin + '/' ||
      !clientId ||
      !clientSecret ||
      !keyText ||
      !urlSafe.test(keyText)
    )
      return null
    const bytes = decode(keyText)
    if (bytes.length !== 32) return null
    const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, [
      'encrypt',
      'decrypt',
    ])
    return { origin: url.origin, clientId, clientSecret, key }
  } catch {
    return null
  }
}

function cookie(name: string, value: string, seconds: number) {
  const sameSite = name === stateName ? 'Lax' : 'Strict'
  return `${name}=${value}; Max-Age=${seconds}; Secure; HttpOnly; SameSite=${sameSite}; Path=${contactsApiPath}`
}

export function clearContactsCookies(headers: Headers) {
  headers.append('Set-Cookie', cookie(stateName, '', 0))
  headers.append('Set-Cookie', cookie(accessName, '', 0))
}

async function seal<T>(name: string, payload: T, config: Configuration, lifetime: number) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encoder = new TextEncoder()
  const data = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: encoder.encode(name),
    },
    config.key,
    encoder.encode(JSON.stringify(payload)),
  )
  return cookie(name, `${encode(iv)}.${encode(new Uint8Array(data))}`, lifetime)
}

async function unseal<T extends Tagged>(
  request: Request,
  name: string,
  schema: z.ZodType<T>,
  config: Configuration,
) {
  const raw =
    request.headers
      .get('Cookie')
      ?.split(';')
      .map((value) => value.trim())
      .filter((value) => value.startsWith(`${name}=`)) ?? []
  if (raw.length !== 1) return null
  const value = raw[0]?.slice(name.length + 1) ?? ''
  const pieces = /^([\w-]{16})\.([\w-]{30,3200})$/.exec(value)
  if (!pieces?.[1] || !pieces[2]) return null
  try {
    const payload = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: decode(pieces[1]),
        additionalData: new TextEncoder().encode(name),
      },
      config.key,
      decode(pieces[2]),
    )
    const data = schema.parse(JSON.parse(new TextDecoder().decode(payload)))
    return data.expires > Date.now() ? data : null
  } catch {
    return null
  }
}

export async function startContactsSession(
  who: ContactsActor,
  config: Configuration,
  headers: Headers,
  returnTo: 'clients' | 'settings' = 'settings',
) {
  const state = encode(crypto.getRandomValues(new Uint8Array(32)))
  const verifier = encode(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = encode(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
  )
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.origin + contactsCallbackPath,
    response_type: 'code',
    access_type: 'online',
    prompt: 'select_account',
    include_granted_scopes: 'false',
    scope: contactsScope,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString()
  headers.append('Set-Cookie', cookie(accessName, '', 0))
  headers.append(
    'Set-Cookie',
    await seal(
      stateName,
      {
        ...who,
        state,
        verifier,
        returnTo,
        expires: Date.now() + stateLifetime * 1000,
      },
      config,
      stateLifetime,
    ),
  )
  return url.href
}

export async function finishContactsSession(
  request: Request,
  config: Configuration,
  headers: Headers,
  fetcher: typeof fetch,
) {
  const params = new URL(request.url).searchParams
  if (params.getAll('state').length !== 1)
    return { connected: false, returnTo: 'settings' as const }
  const pending = await unseal(request, stateName, statePayload, config)
  if (!pending || pending.state !== params.get('state'))
    return { connected: false, returnTo: 'settings' as const }
  const failure = { connected: false, returnTo: pending.returnTo }
  clearContactsCookies(headers)
  const code = params.get('code')
  if (params.has('error') || params.getAll('code').length !== 1 || !code || code.length > 4096)
    return failure
  const response = await contactsFetch(fetcher, 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier: pending.verifier,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.origin + contactsCallbackPath,
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(8_000),
  }).catch(() => null)
  if (!response?.ok) return failure
  const data = z
    .object({
      access_token: accessPayload.shape.token,
      token_type: z.string().regex(/^bearer$/i),
      expires_in: z.number().int().positive(),
      scope: z.literal(contactsScope),
    })
    .safeParse(await response.json())
  if (!data.success) return failure
  const lifetime = Math.min(accessLifetime, data.data.expires_in)
  const { userId, tenantId } = pending
  const session = {
    userId,
    tenantId,
    token: data.data.access_token,
    expires: Date.now() + lifetime * 1000,
  }
  headers.append('Set-Cookie', await seal(accessName, session, config, lifetime))
  return { connected: true, returnTo: pending.returnTo }
}

export async function readContactsSession(
  request: Request,
  config: Configuration,
  who: ContactsActor,
) {
  const session = await unseal(request, accessName, accessPayload, config)
  return session?.userId === who.userId && session.tenantId === who.tenantId ? session.token : null
}
