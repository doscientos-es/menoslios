import { describe, expect, it, vi } from 'vitest'

import { contactsScope } from './google'
import { googleContactsApi } from './http'

const app = 'https://menoslios.example'
const sessionUrl = app + '/api/google-contacts/session'
const callbackUrl = app + '/api/google-contacts/callback'
const tenantId = '181c7fb3-e6b9-4935-acf1-434893ac07fe'
const otherTenant = 'e8687b0d-c461-4c21-a74f-eb0b78bef3c1'
const userId = '4dc45215-a971-48c3-b691-b70dfad8dda1'
const otherUser = '70ef3838-8ca6-4b8e-87ae-35b906547dce'
const env = {
  APP_URL: app,
  GOOGLE_CONTACTS_CLIENT_ID: 'fake-google-client',
  GOOGLE_CONTACTS_CLIENT_SECRET: 'fake-google-secret',
  GOOGLE_CONTACTS_SESSION_KEY: Buffer.alloc(32, 7).toString('base64url'),
  GOOGLE_CONTACTS_ENABLED: 'true',
  SUPABASE_URL: 'https://supabase.example',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'fake-publishable',
}

const contactA = {
  resourceName: 'people/c123',
  names: [{ displayName: 'Ana Ficticia' }],
  emailAddresses: [{ value: 'ana@example.test' }],
  organizations: [{ name: 'Empresa ficticia' }],
  phoneNumbers: [{ value: '+34 611 222 333' }],
  birthdays: ['private-unrequested'],
}
const contactB = {
  resourceName: 'people/c456',
  names: [{ displayName: 'Eva Ficticia' }],
  phoneNumbers: [{ value: '644 555 666' }],
}
const contactC = {
  resourceName: 'people/c789',
  names: [{ displayName: 'Otra ficha' }],
  emailAddresses: [{ value: ' ANA@EXAMPLE.TEST ' }],
}
const contactD = {
  resourceName: 'people/c777',
  emailAddresses: [{ value: 'sin-nombre@example.test' }],
}
const contacts = [contactA, contactB, contactC, contactD]

function fixture() {
  const state = {
    role: true,
    paid: true,
    accepts: true,
    missingKind: false,
    emailPhone: [{ email: '', phone: '0034 644555666' }],
    writes: [] as unknown[],
    incomingOAuthCode: false,
    authUnavailable: false,
  }
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const request = new Request(input, init)
    expect(request.redirect).toBe('manual')
    const { hostname, pathname, searchParams } = new URL(request.url)
    if (hostname === 'oauth2.googleapis.com') {
      if (state.incomingOAuthCode) return Response.json({}, { status: 400 })
      state.incomingOAuthCode = true
      const exchange = new URLSearchParams(await request.text())
      expect(exchange.get('grant_type')).toBe('authorization_code')
      expect(exchange.get('code_verifier')).toMatch(/^[\w-]{43}$/)
      expect(request.cache).toBe('no-store')
      return Response.json({
        access_token: 'fake-access-token',
        token_type: 'Bearer',
        expires_in: 3600,
        scope: contactsScope,
        refresh_token: 'unused-refresh-token',
      })
    }
    if (hostname === 'people.googleapis.com') {
      expect(request.method).toBe('GET')
      expect(request.headers.get('authorization')).toBe('Bearer fake-access-token')
      expect(searchParams.get('sources')).toBe('READ_SOURCE_TYPE_CONTACT')
      expect(searchParams.get('personFields') ?? searchParams.get('readMask')).toBe(
        'names,organizations,emailAddresses,phoneNumbers',
      )
      expect(searchParams.get('requestSyncToken')).toBeNull()
      if (pathname.endsWith('connections'))
        return Response.json({
          connections: searchParams.has('pageToken') ? [contactB] : [contactA],
          nextPageToken: 'next',
        })
      if (pathname.endsWith('searchContacts'))
        return Response.json({
          results: searchParams.get('query') ? [{ person: contactB }] : [],
        })
      if (pathname.endsWith('batchGet'))
        return Response.json({
          responses: contacts
            .filter((person) => searchParams.getAll('resourceNames').includes(person.resourceName))
            .map((person) => ({ person })),
        })
    }
    if (hostname !== 'supabase.example') throw new Error('unexpected upstream')
    expect(request.cache).toBe('no-store')
    expect(request.headers.get('apikey')).toBe('fake-publishable')
    const auth = request.headers.get('authorization')
    expect(['Bearer fake-jwt', 'Bearer other-jwt']).toContain(auth)
    if (pathname === '/auth/v1/user' && state.authUnavailable)
      return Response.json({ message: 'unavailable' }, { status: 503 })
    if (pathname === '/auth/v1/user')
      return Response.json({ id: auth === 'Bearer fake-jwt' ? userId : otherUser })
    if (pathname.endsWith('/has_role')) {
      expect((await request.json()).allowed).toEqual(['owner', 'admin'])
      return Response.json(state.role)
    }
    if (pathname.endsWith('/tenant_can_write')) return Response.json(state.paid)
    if (pathname.endsWith('/company_onboarding_allows_workspace'))
      return Response.json(state.accepts)
    if (pathname.endsWith('/client_types'))
      return Response.json(state.missingKind ? [] : [{ value: 'persona' }])
    if (pathname.endsWith('/clients') && request.method === 'GET') {
      expect(searchParams.get('tenant_id')).toBe(`eq.${tenantId}`)
      expect(searchParams.has('archived_at')).toBe(false)
      return Response.json(searchParams.get('offset') === '0' ? state.emailPhone : [])
    }
    if (pathname.endsWith('/clients') && request.method === 'POST') {
      expect(request.headers.get('prefer')).not.toContain('merge-duplicates')
      state.writes.push(await request.json())
      return Response.json([{ id: 'new-client' }], { status: 201 })
    }
    throw new Error('unexpected request')
  })

  function action(input: object, options?: { cookie?: string; bearer?: string; origin?: string }) {
    return googleContactsApi(
      new Request(sessionUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: options?.origin ?? app,
          Authorization: `Bearer ${options?.bearer ?? 'fake-jwt'}`,
          Cookie: options?.cookie ?? '',
        },
        body: JSON.stringify({ tenantId, ...input }),
      }),
      env,
      fetcher,
    )
  }

  function callback(params: URLSearchParams, cookie = '') {
    return googleContactsApi(
      new Request(`${callbackUrl}?${params.toString()}`, {
        headers: { Cookie: cookie },
      }),
      env,
      fetcher,
    )
  }

  async function start(returnTo?: 'clients' | 'settings') {
    const response = await action({ action: 'start', ...(returnTo ? { returnTo } : {}) })
    expect(response.status).toBe(200)
    const url = new URL((await response.json()).url)
    const pending = cookieValue(response, '__Secure-ml-contacts-state')
    expect(pending).not.toBe('')
    return {
      params: new URLSearchParams({
        code: 'fake-google-code',
        state: url.searchParams.get('state') ?? '',
      }),
      pending,
      url,
    }
  }

  async function connect() {
    const { params, pending } = await start()
    const response = await callback(params, pending)
    const cookie = cookieValue(response, '__Secure-ml-contacts-import')
    expect(cookie).not.toBe('')
    return { cookie, response }
  }

  return { state, fetcher, action, callback, start, connect }
}

function cookieValue(response: Response, name: string) {
  const found = response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';')[0])
    .filter((cookie) => cookie?.startsWith(`${name}=`) && cookie !== `${name}=`)
  return found.at(-1) ?? ''
}

describe('Google Contacts worker import', () => {
  it('returns to Clients after Google authorization or a denied request', async () => {
    const { start, callback } = fixture()
    const denied = await start('clients')
    const failed = await callback(
      new URLSearchParams({ state: denied.params.get('state') ?? '', error: 'access_denied' }),
      denied.pending,
    )
    expect(failed.headers.get('Location')).toBe(`${app}/clientes?contacts=error`)
    const accepted = await start('clients')
    const result = await callback(accepted.params, accepted.pending)
    expect(result.headers.get('Location')).toBe(`${app}/clientes?contacts=importar`)
  })
  it('does not report an expired session when the authentication service is unavailable', async () => {
    const { state, action } = fixture()
    state.authUnavailable = true
    const response = await action({ action: 'status' })
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'unavailable' })
  })
  it('fails closed when disabled and does no upstream work for wrong origins', async () => {
    const { fetcher, action } = fixture()
    const status = await googleContactsApi(
      new Request(sessionUrl, {
        method: 'POST',
        body: JSON.stringify({ tenantId, action: 'status' }),
        headers: { 'Content-Type': 'application/json' },
      }),
      { ...env, GOOGLE_CONTACTS_ENABLED: 'false' },
      fetcher,
    )
    expect(await status.json()).toEqual({ enabled: false, connected: false })
    expect((await action({ action: 'start' }, { origin: 'https://evil.example' })).status).toBe(403)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('rechecks role and company well before asking Google for access or data', async () => {
    const { state, action, connect, fetcher } = fixture()
    state.role = false
    expect((await action({ action: 'start' })).status).toBe(403)
    state.role = true
    const { cookie } = await connect()
    state.paid = false
    fetcher.mockClear()
    expect((await action({ action: 'browse' }, { cookie })).status).toBe(403)
    expect(
      fetcher.mock.calls.some(([url]) =>
        (url instanceof Request ? url.url : typeof url === 'string' ? url : url.href).includes(
          'googleapis.com',
        ),
      ),
    ).toBe(false)
  })

  it('asks only read-only online access using PKCE, handles denial and blocks state/cookie/code replay', async () => {
    const { start, callback, fetcher } = fixture()
    const { url, params, pending } = await start()
    expect(url.searchParams.get('scope')).toBe(contactsScope)
    expect(url.searchParams.get('access_type')).toBe('online')
    expect(url.searchParams.get('include_granted_scopes')).toBe('false')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('code_challenge')).toHaveLength(43)
    expect(pending).not.toContain(url.searchParams.get('state'))
    fetcher.mockClear()
    expect((await callback(params)).headers.get('Location')).toContain('contacts=error')
    expect(
      (await callback(new URLSearchParams({ state: 'bad', code: 'a' }), pending)).headers.get(
        'Location',
      ),
    ).toContain('contacts=error')
    const denied = await callback(
      new URLSearchParams({ state: params.get('state') ?? '', error: 'access_denied' }),
      pending,
    )
    expect(denied.headers.get('Location')).toContain('contacts=error')
    expect(denied.headers.getSetCookie().every((cookie) => cookie.includes('Max-Age=0'))).toBe(true)
    expect(fetcher).not.toHaveBeenCalled()
    const fresh = await start()
    const response = await callback(fresh.params, fresh.pending)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer')
    expect(response.headers.get('Location')).toBe(
      `${app}/ajustes?tab=integraciones&contacts=importar`,
    )
    const session = response.headers.getSetCookie().find((cookie) => cookie.includes('Max-Age=900'))
    expect(session).toMatch(/HttpOnly; SameSite=Strict; Path=\/api\/google-contacts\//)
    expect(session).not.toMatch(/unused-refresh-token|fake-access-token/)
    expect((await callback(fresh.params, fresh.pending)).headers.get('Location')).toContain(
      'contacts=error',
    )
  })

  it('isolates the connected session per logged-in user and tenant, with browse pages and search', async () => {
    const { action, connect } = fixture()
    const { cookie } = await connect()
    expect((await action({ action: 'browse' }, { cookie, bearer: 'other-jwt' })).status).toBe(409)
    expect((await action({ action: 'browse', tenantId: otherTenant }, { cookie })).status).toBe(409)
    const page = await action({ action: 'browse' }, { cookie })
    expect(page.headers.get('Cache-Control')).toBe('private, no-store')
    const first = await page.json()
    expect(first).toEqual({
      contacts: [
        {
          id: 'people/c123',
          company: 'Empresa ficticia',
          name: 'Ana Ficticia',
          phone: '+34 611 222 333',
          email: 'ana@example.test',
        },
      ],
      nextPage: 'next',
    })
    expect(
      (await (await action({ action: 'browse', page: first.nextPage }, { cookie })).json())
        .contacts[0].id,
    ).toBe('people/c456')
    expect(
      (await (await action({ action: 'search', query: 'Eva' }, { cookie })).json()).contacts[0]
        .name,
    ).toBe('Eva Ficticia')
    expect(
      (await action({ action: 'close' }, { cookie })).headers
        .getSetCookie()
        .every((value) => value.includes('Max-Age=0')),
    ).toBe(true)
  })

  it('never writes on preview; rechecks chosen fields and skips duplicates before insert-only confirmation', async () => {
    const { state, action, connect } = fixture()
    const { cookie } = await connect()
    const ids = contacts.map(({ resourceName }) => resourceName)
    const preview = await (await action({ action: 'preview', ids }, { cookie })).json()
    expect(preview.rows.map(({ status }: { status: string }) => status)).toEqual([
      'ready',
      'duplicate',
      'duplicate',
      'missing_name',
    ])
    expect(state.writes).toHaveLength(0)
    state.emailPhone.push({ email: 'ANA@EXAMPLE.TEST', phone: '' })
    const stale = await action({ action: 'commit', ids, snapshot: preview.snapshot }, { cookie })
    expect(await stale.json()).toEqual({ error: 'preview_changed' })
    expect(state.writes).toHaveLength(0)
    state.emailPhone.pop()
    const confirmed = await action(
      { action: 'commit', ids, snapshot: preview.snapshot },
      { cookie },
    )
    expect(await confirmed.json()).toEqual({ created: 1 })
    expect(state.writes).toEqual([
      [
        {
          tenant_id: tenantId,
          kind: 'persona',
          email: 'ana@example.test',
          phone: '+34 611 222 333',
          name: 'Empresa ficticia',
          notes: 'Contacto: Ana Ficticia',
        },
      ],
    ])
    expect(confirmed.headers.getSetCookie().every((value) => value.includes('Max-Age=0'))).toBe(
      true,
    )
  })
})
