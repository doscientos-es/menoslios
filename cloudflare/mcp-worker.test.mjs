import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { createRequire } from 'node:module'
import { test } from 'node:test'

const require = createRequire(import.meta.url)
const wranglerRequire = createRequire(require.resolve('wrangler/package.json'))
const { Miniflare, convertV4MiniflareOptions } = wranglerRequire('miniflare')

const app = 'https://app.menoslios.com'
const issuer = 'https://mcp.menoslios.com'
const resource = `${issuer}/mcp`
const clientId = 'https://chatgpt.com/oauth/client.json'
const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect'
const supabase = 'https://fixture.supabase.co'
const user = '10000000-0000-4000-8000-000000000001'
const tenant = '10000000-0000-4000-8000-000000000002'
const otherTenant = '10000000-0000-4000-8000-000000000003'
const clientRow = '10000000-0000-4000-8000-000000000004'
const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
const jwt = `${encode({ alg: 'ES256' })}.${encode({ exp: Math.floor(Date.now() / 1000) + 3600, sub: user })}.synthetic-signature`
const publishableKey = 'sb_publishable_fake_key'
const scopes =
  'clients:read clients:write agenda:read office:read projects:read profitability:read estimates:draft estimates:write work:draft visits:report_draft visits:day visits:write'
const centerId = '10000000-0000-4000-8000-000000000005'

await test('Worker pilot uses consent, PKCE and an opaque resource token to read only the chosen company', async () => {
  let role = 'owner'
  let liaAccess = true
  let observed = 0
  let recentReads = 0
  const createdAt = '2026-12-17T10:00:00Z'
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const jwksUri = 'https://chatgpt.com/oauth/jwks.json'
  const kid = 'synthetic-chatgpt-key'

  const upstream = async (request) => {
    const url = new URL(request.url)
    if (url.href === clientId) {
      return Response.json({
        client_id: clientId,
        client_name: 'ChatGPT',
        redirect_uris: [redirectUri],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'private_key_jwt',
        token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
        token_endpoint_auth_signing_alg: 'RS256',
        jwks_uri: jwksUri,
      })
    }
    if (url.href === jwksUri) {
      return Response.json({
        keys: [{ ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' }],
      })
    }
    assert.equal(url.origin, supabase)
    if (url.pathname === '/auth/v1/token') {
      const { refresh_token } = await request.json()
      assert.ok(['separate-session', 'rotated-session'].includes(refresh_token))
      return Response.json({ access_token: jwt, refresh_token: 'rotated-session' })
    }
    assert.equal(request.headers.get('authorization'), `Bearer ${jwt}`)
    assert.equal(request.headers.get('apikey'), publishableKey)
    if (url.pathname === '/auth/v1/user') {
      return Response.json({ id: user, aud: 'authenticated', role: 'authenticated' })
    }
    if (url.pathname === '/rest/v1/memberships') {
      assert.equal(url.searchParams.get('user_id'), `eq.${user}`)
      const requestedTenant = url.searchParams.get('tenant_id')
      assert.ok([`eq.${tenant}`, `eq.${otherTenant}`].includes(requestedTenant))
      return Response.json(requestedTenant === `eq.${tenant}` && role ? [{ role }] : [])
    }
    if (url.pathname === '/rest/v1/rpc/mcp_my_field_report_access') {
      assert.deepEqual(await request.json(), { p_tenant: tenant })
      return Response.json(role === 'technician' && liaAccess)
    }
    if (url.pathname === '/rest/v1/rpc/ai_my_access') {
      assert.deepEqual(await request.json(), { p_tenant: tenant })
      return Response.json(liaAccess)
    }
    if (url.pathname === '/rest/v1/clients') {
      if (url.searchParams.get('id') === `eq.${otherTenant}`) {
        assert.equal(url.searchParams.get('tenant_id'), `eq.${tenant}`)
        assert.equal(url.searchParams.get('select'), 'id,name,created_at')
        return Response.json([])
      }
      if (url.searchParams.get('id') === `eq.${clientRow}`) {
        assert.equal(url.searchParams.get('tenant_id'), `eq.${tenant}`)
        if (url.searchParams.get('select') === 'id,name,created_at') {
          assert.equal(url.searchParams.get('archived_at'), 'is.null')
          return Response.json({
            id: clientRow,
            name: 'Cliente ficticio',
            created_at: createdAt,
            tax_id: 'hidden',
          })
        }
        if (url.searchParams.get('select') === 'id,name') {
          assert.equal(url.searchParams.get('archived_at'), 'is.null')
          return Response.json([{ id: clientRow, name: 'Cliente ficticio' }])
        }
        assert.equal(url.searchParams.get('select'), 'id')
        return Response.json([{ id: clientRow }])
      }
      assert.equal(url.searchParams.get('tenant_id'), `eq.${tenant}`)
      assert.equal(url.searchParams.get('select'), 'id,name,created_at')
      assert.equal(url.searchParams.get('offset'), '0')
      const row = {
        id: clientRow,
        name: 'Cliente ficticio',
        created_at: createdAt,
        email: 'not-in-result@fixture.test',
      }
      if (url.searchParams.get('limit') === '2') {
        assert.equal(url.searchParams.get('order'), 'created_at.desc,id.asc')
        assert.equal(url.searchParams.has('name'), false)
        recentReads += 1
        return Response.json([row, { ...row, id: otherTenant, created_at: '2026-12-16T10:00:00Z' }])
      }
      assert.equal(url.searchParams.get('order'), 'name.asc,id.asc')
      assert.equal(url.searchParams.get('limit'), '51')
      observed += 1
      return Response.json([row])
    }
    if (url.pathname === '/rest/v1/service_locations') {
      assert.equal(url.searchParams.get('tenant_id'), `eq.${tenant}`)
      assert.equal(url.searchParams.get('client_id'), `eq.${clientRow}`)
      assert.equal(url.searchParams.get('active'), 'eq.true')
      if (url.searchParams.get('select') === 'id,name,city') {
        assert.equal(url.searchParams.get('limit'), '21')
        return Response.json([
          { id: centerId, name: 'Taller Norte', city: 'Mataró', address: 'hidden' },
        ])
      }
      return Response.json([{ id: centerId, name: 'Taller Norte' }])
    }
    if (url.pathname === '/rest/v1/work_orders') {
      assert.equal(url.searchParams.get('tenant_id'), `eq.${tenant}`)
      assert.equal(url.searchParams.get('select'), 'id,title,status')
      assert.equal(url.searchParams.get('limit'), '11')
      return Response.json([
        { id: clientRow, title: 'Trabajo ficticio', status: 'completed', notes: 'not-in-result' },
      ])
    }
    if (url.pathname === '/rest/v1/rpc/ai_my_visit_report_access') {
      const args = await request.json()
      return Response.json(liaAccess && args.p_tenant === tenant && args.p_visit === clientRow)
    }
    if (
      ['/rest/v1/rpc/list_office_visits', '/rest/v1/rpc/my_assigned_visits'].includes(url.pathname)
    ) {
      const office = url.pathname.endsWith('/list_office_visits')
      const period = office && url.searchParams.get('select')?.includes('client_name')
      assert.equal(role === 'technician', !office)
      assert.deepEqual(await request.json(), {
        p_tenant_id: tenant,
        p_from: '2026-12-03',
        p_to: period ? '2026-12-09' : '2026-12-03',
        ...(office && { p_assigned_user_id: null, p_page: period ? 1 : 0 }),
      })
      return Response.json([
        {
          id: clientRow,
          status: 'scheduled',
          client_name: 'Cliente ficticio',
          location_name: 'Taller Norte',
          title: 'Visita ficticia',
          scheduled_start_at: '2026-12-03T10:00:00Z',
          scheduled_end_at: '2026-12-03T11:00:00Z',
          address: 'Calle Uno',
          timezone: 'Europe/Madrid',
          priority: 'normal',
          updated_at: '2026-12-03T08:00:00Z',
          notes: 'not-in-result',
        },
      ])
    }
    return new Response('Unexpected synthetic upstream request', { status: 501 })
  }

  const worker = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      scriptPath: '.wrangler-dry-run/mcp/worker.js',
      compatibilityDate: '2026-11-30',
      compatibilityFlags: ['nodejs_compat', 'global_fetch_strictly_public'],
      kvNamespaces: ['OAUTH_KV'],
      ratelimits: {
        MCP_RATE_LIMITER: { namespace_id: '25431', simple: { limit: 75, period: 60 } },
      },
      bindings: {
        MCP_ENABLED: 'true',
        MCP_OPENAI_DOMAIN_CHALLENGE: 'fixture-domain-verification-token',
        MCP_SUPABASE_URL: supabase,
        MCP_SUPABASE_PUBLISHABLE_KEY: publishableKey,
      },
      outboundService: upstream,
    }),
  )

  const dispatch = (path, init = {}) =>
    worker.dispatchFetch(`${issuer}${path}`, { ...init, redirect: 'manual' })

  const mcp = async (method, params, token) => {
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    }
    if (token) headers.Authorization = `Bearer ${token}`
    const response = await dispatch('/mcp', {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
    assert.equal(response.status, 200, await response.clone().text())
    return (await response.json()).result
  }

  try {
    assert.equal((await dispatch('/healthz')).status, 200)
    const domain = await dispatch('/.well-known/openai-apps-challenge')
    assert.equal(domain.status, 200)
    assert.equal(await domain.text(), 'fixture-domain-verification-token')
    const metadata = await (await dispatch('/.well-known/oauth-protected-resource/mcp')).json()
    assert.equal(metadata.resource, resource)
    assert.deepEqual(metadata.authorization_servers, [issuer])
    const authMetadata = await (await dispatch('/.well-known/oauth-authorization-server')).json()
    assert.equal(authMetadata.issuer, issuer)
    assert.equal(authMetadata.client_id_metadata_document_supported, true)
    assert.equal(authMetadata.authorization_response_iss_parameter_supported, true)
    assert.ok(authMetadata.code_challenge_methods_supported.includes('S256'))
    assert.equal(authMetadata.registration_endpoint, undefined)

    const listed = await mcp('tools/list', {})
    assert.deepEqual(
      listed.tools.map((tool) => tool.name),
      [
        'buscar_clientes',
        'consultar_agenda',
        'ver_ficha_cliente',
        'consultar_agenda_periodo',
        'crear_cliente',
        'modificar_cliente',
        'ver_detalle_presupuesto',
        'modificar_partida_presupuesto',
        'crear_presupuesto',
        'modificar_presupuesto',
        'buscar_presupuestos',
        'buscar_proyectos',
        'consultar_rentabilidad_proyecto',
        'buscar_catalogo',
        'consultar_stock',
        'consultar_trabajos',
        'consultar_trabajos_por_facturar',
        'preparar_presupuesto',
        'preparar_trabajo',
        'buscar_visitas_para_parte',
        'preparar_parte_visita',
        'consultar_jornada',
        'leer_parte_visita',
        'proponer_inicio_visita',
        'proponer_anotacion_parte',
        'confirmar_cambio_visita',
      ],
    )
    assert.deepEqual(listed.tools[0]._meta.securitySchemes, [
      { type: 'oauth2', scopes: ['clients:read'] },
    ])
    const lookup = {
      name: 'buscar_clientes',
      arguments: { query: 'Obra', companyId: otherTenant },
    }
    const anonymous = await mcp('tools/call', lookup)
    assert.equal(anonymous.isError, true)
    assert.match(anonymous._meta['mcp/www_authenticate'][0], /oauth-protected-resource\/mcp/)
    assert.equal(observed, 0)
    const directAppToken = await dispatch('/mcp', {
      method: 'POST',
      headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: lookup }),
    })
    assert.equal(directAppToken.status, 401)
    assert.equal(observed, 0)

    const verifier = randomBytes(32).toString('base64url')
    const authorization = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      scope: scopes,
      resource,
      state: 'synthetic-state',
    })
    const wrongClient = new URLSearchParams(authorization)
    wrongClient.set('client_id', 'https://unrelated.example.test/client.json')
    assert.equal((await dispatch(`/authorize?${wrongClient}`)).status, 400)
    const consent = await dispatch(`/authorize?${authorization}`)
    assert.equal(consent.status, 303, await consent.clone().text())
    const consentUrl = new URL(consent.headers.get('location'))
    assert.equal(consentUrl.origin, app)
    assert.equal(consentUrl.pathname, '/conexion-chatgpt')
    const handle = consentUrl.searchParams.get('handle')
    assert.ok(handle)
    const cookie = consent.headers
      .getSetCookie()
      .map((entry) => entry.split(';')[0])
      .join('; ')
    assert.match(cookie, /^__Host-/)
    const approve = (companyId, origin = app, boundCookie = cookie) =>
      dispatch('/decision', {
        method: 'POST',
        headers: {
          Origin: origin,
          Cookie: boundCookie,
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jwt}`,
        },
        body: JSON.stringify({
          decision: 'approve',
          handle,
          companyId,
          renewal: 'not-requested',
        }),
      })
    assert.equal((await approve(tenant, 'https://unrelated.example.test')).status, 403)
    assert.equal((await approve(otherTenant)).status, 403)
    assert.equal((await approve(tenant, app, '')).status, 400)
    liaAccess = false
    assert.equal((await approve(tenant)).status, 403)
    liaAccess = true
    role = 'editor'
    assert.equal((await approve(tenant)).status, 403)
    role = 'admin'
    const approval = await approve(tenant)
    assert.equal(approval.status, 200, await approval.clone().text())
    const returned = new URL((await approval.json()).redirectTo)
    assert.equal(returned.origin + returned.pathname, redirectUri)
    assert.equal(returned.searchParams.get('state'), 'synthetic-state')
    assert.equal(returned.searchParams.get('iss'), issuer)
    assert.equal((await approve(tenant)).status, 400)

    const wrongTokenClient = await dispatch('/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: 'https://unrelated.example.test/client.json' }),
    })
    assert.equal(wrongTokenClient.status, 401)

    const now = Math.floor(Date.now() / 1000)
    const assertionProof = `${encode({ alg: 'RS256', kid, typ: 'JWT' })}.${encode({
      iss: clientId,
      sub: clientId,
      aud: issuer,
      iat: now,
      exp: now + 60,
      jti: randomBytes(16).toString('base64url'),
    })}`
    const assertion = `${assertionProof}.${sign('RSA-SHA256', Buffer.from(assertionProof), privateKey).toString('base64url')}`
    const response = await dispatch('/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
        client_assertion: assertion,
        code: returned.searchParams.get('code'),
        code_verifier: verifier,
        redirect_uri: redirectUri,
        resource,
      }),
    })
    assert.equal(response.status, 200, await response.clone().text())
    const result = await response.json()
    assert.equal(
      result.refresh_token,
      undefined,
      'a short connection never receives a refresh token',
    )
    assert.equal(result.refresh_token, undefined)
    assert.ok(result.access_token)
    assert.notEqual(result.access_token, jwt)
    assert.ok(result.expires_in <= 900)

    const read = await mcp('tools/call', lookup, result.access_token)
    assert.deepEqual(read.structuredContent, {
      clients: [{ id: clientRow, name: 'Cliente ficticio', createdAt }],
      nextPage: null,
    })
    const recent = {
      name: 'buscar_clientes',
      arguments: { order: 'newest', pageSize: 1, companyId: otherTenant },
    }
    assert.equal((await mcp('tools/call', recent)).isError, true)
    assert.equal(recentReads, 0)
    assert.deepEqual((await mcp('tools/call', recent, result.access_token)).structuredContent, {
      clients: [{ id: clientRow, name: 'Cliente ficticio', createdAt }],
      nextPage: 1,
    })
    assert.equal(recentReads, 1)
    const summary = (id) =>
      mcp(
        'tools/call',
        {
          name: 'ver_ficha_cliente',
          arguments: { clientId: id, companyId: otherTenant },
        },
        result.access_token,
      )
    assert.deepEqual((await summary(clientRow)).structuredContent, {
      client: {
        id: clientRow,
        name: 'Cliente ficticio',
        createdAt,
        url: `${app}/clientes/${clientRow}`,
        locations: [{ id: centerId, name: 'Taller Norte', city: 'Mataró' }],
        hasMoreLocations: false,
      },
    })
    assert.deepEqual((await summary(otherTenant)).structuredContent, { client: null })
    const period = (to) =>
      mcp(
        'tools/call',
        {
          name: 'consultar_agenda_periodo',
          arguments: { from: '2026-12-03', to, page: 1, companyId: otherTenant },
        },
        result.access_token,
      )
    assert.equal((await period('2026-12-02')).isError, true)
    assert.equal((await period('2027-01-03')).isError, true)
    assert.deepEqual((await period('2026-12-09')).structuredContent, {
      entries: [
        {
          id: clientRow,
          title: 'Visita ficticia',
          clientName: 'Cliente ficticio',
          locationName: 'Taller Norte',
          status: 'scheduled',
          startsAt: '2026-12-03T10:00:00Z',
          endsAt: '2026-12-03T11:00:00Z',
        },
      ],
      nextPage: null,
    })
    const agenda = await mcp(
      'tools/call',
      { name: 'consultar_agenda', arguments: { day: '2026-12-03' } },
      result.access_token,
    )
    assert.deepEqual(agenda.structuredContent, {
      entries: [
        {
          title: 'Visita ficticia',
          startsAt: '2026-12-03T10:00:00Z',
          endsAt: '2026-12-03T11:00:00Z',
        },
      ],
    })
    const workTool = { name: 'consultar_trabajos', arguments: { query: 'Trabajo' } }
    const work = await mcp('tools/call', workTool, result.access_token)
    assert.deepEqual(work.structuredContent, {
      work: [
        {
          id: clientRow,
          title: 'Trabajo ficticio',
          status: 'completed',
          url: app + '/trabajos/' + clientRow,
        },
      ],
      truncated: false,
    })
    const quote = {
      title: 'Revisión de caldera',
      clientId: clientRow,
      suggestion: {
        message: 'Pendiente de revisar.',
        lines: [
          {
            description: 'Revisión',
            details: null,
            kind: 'labor',
            unit: 'h',
            quantity: 1,
            unitPriceCents: null,
          },
        ],
      },
    }
    const draft = await mcp(
      'tools/call',
      { name: 'preparar_presupuesto', arguments: quote },
      result.access_token,
    )
    const draftUrl = new URL(draft.structuredContent.reviewUrl)
    assert.equal(draftUrl.origin + draftUrl.pathname, app + '/presupuestos/nuevo')
    const reviewId = draftUrl.searchParams.get('mcpReview')
    assert.ok(reviewId)
    const readReview = (companyId, token) =>
      dispatch('/estimate-review', {
        method: 'POST',
        headers: {
          Origin: app,
          'Content-Type': 'application/json',
          ...(token && { Authorization: 'Bearer ' + token }),
        },
        body: JSON.stringify({ companyId, reviewId }),
      })
    assert.equal((await readReview(tenant)).status, 401)
    assert.equal((await readReview(otherTenant, jwt)).status, 404)
    assert.deepEqual(await (await readReview(tenant, jwt)).json(), quote)
    const workProposal = {
      clientId: clientRow,
      title: 'Reparar bomba',
      kind: 'repair',
      summary: 'Revisar la pérdida de presión.',
      centerName: 'Taller Norte',
      hints: { preferredDay: '2026-12-05', assigneeName: 'Técnica de prueba' },
    }
    const stagedWork = await mcp(
      'tools/call',
      { name: 'preparar_trabajo', arguments: workProposal },
      result.access_token,
    )
    const stagedWorkUrl = new URL(stagedWork.structuredContent.reviewUrl)
    assert.equal(stagedWorkUrl.origin + stagedWorkUrl.pathname, app + '/trabajos')
    const workReviewId = stagedWorkUrl.searchParams.get('mcpReview')
    assert.ok(workReviewId)
    const readWorkReview = (companyId, token) =>
      dispatch('/work-review', {
        method: 'POST',
        headers: {
          Origin: app,
          'Content-Type': 'application/json',
          ...(token && { Authorization: 'Bearer ' + token }),
        },
        body: JSON.stringify({ companyId, reviewId: workReviewId }),
      })
    assert.equal((await readWorkReview(tenant)).status, 401)
    assert.equal((await readWorkReview(otherTenant, jwt)).status, 404)
    assert.deepEqual(await (await readWorkReview(tenant, jwt)).json(), {
      ...workProposal,
      clientName: 'Cliente ficticio',
      locationId: centerId,
    })
    const pending = await mcp(
      'tools/call',
      { name: 'buscar_visitas_para_parte', arguments: { day: '2026-12-03' } },
      result.access_token,
    )
    assert.deepEqual(pending.structuredContent?.visits, [
      {
        visitId: clientRow,
        title: 'Visita ficticia',
        startsAt: '2026-12-03T10:00:00Z',
        endsAt: '2026-12-03T11:00:00Z',
      },
    ])
    const reportProposal = {
      visitId: clientRow,
      suggestion: {
        workDone: 'Visita de prueba',
        incidents: '',
        nextActions: '',
        duration: '30 min',
        materials: '',
      },
    }
    const report = await mcp(
      'tools/call',
      { name: 'preparar_parte_visita', arguments: reportProposal },
      result.access_token,
    )
    const reportUrl = new URL(report.structuredContent.reviewUrl)
    assert.equal(reportUrl.origin + reportUrl.pathname, app + '/revision-parte')
    assert.deepEqual([...reportUrl.searchParams.keys()], ['review'])
    const readReport = (companyId, token) =>
      dispatch('/visit-report-review', {
        method: 'POST',
        headers: {
          Origin: app,
          'Content-Type': 'application/json',
          ...(token && { Authorization: 'Bearer ' + token }),
        },
        body: JSON.stringify({ companyId, reviewId: reportUrl.searchParams.get('review') }),
      })
    assert.equal((await readReport(tenant)).status, 401)
    assert.equal((await readReport(otherTenant, jwt)).status, 404)
    assert.deepEqual(await (await readReport(tenant, jwt)).json(), reportProposal)
    liaAccess = false
    assert.equal((await readReport(tenant, jwt)).status, 404)
    assert.equal((await readWorkReview(tenant, jwt)).status, 404)
    assert.equal((await readReview(tenant, jwt)).status, 404)
    assert.equal((await mcp('tools/call', workTool, result.access_token)).isError, true)
    assert.equal((await mcp('tools/call', lookup, result.access_token)).isError, true)
    liaAccess = true
    role = null
    assert.equal((await mcp('tools/call', lookup, result.access_token)).isError, true)
    assert.equal(observed, 1)

    // A technician can accept just the assigned report scope from a wider OAuth request.
    role = 'technician'
    async function connectField() {
      const fieldRequest = new URLSearchParams(authorization)
      fieldRequest.set('scope', [...new Set([...scopes.split(' '), 'offline_access'])].join(' '))
      const fieldConsent = await dispatch(`/authorize?${fieldRequest}`)
      assert.equal(fieldConsent.status, 303)
      const fieldHandle = new URL(fieldConsent.headers.get('location')).searchParams.get('handle')
      const fieldCookie = fieldConsent.headers
        .getSetCookie()
        .map((entry) => entry.split(';')[0])
        .join('; ')
      const fieldDecision = await dispatch('/decision', {
        method: 'POST',
        headers: {
          Origin: app,
          Cookie: fieldCookie,
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jwt}`,
        },
        body: JSON.stringify({
          decision: 'approve',
          handle: fieldHandle,
          renewal: 'separate-session',
          companyId: tenant,
          dayAccess: true,
        }),
      })
      assert.equal(fieldDecision.status, 200, await fieldDecision.clone().text())
      const fieldReturn = new URL((await fieldDecision.json()).redirectTo)
      const proof = `${encode({ alg: 'RS256', kid, typ: 'JWT' })}.${encode({ iss: clientId, sub: clientId, aud: issuer, iat: now, exp: now + 60, jti: randomBytes(16).toString('base64url') })}`
      const fieldAssertion = `${proof}.${sign('RSA-SHA256', Buffer.from(proof), privateKey).toString('base64url')}`
      const fieldToken = await dispatch('/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
          client_assertion: fieldAssertion,
          code: fieldReturn.searchParams.get('code'),
          code_verifier: verifier,
          redirect_uri: redirectUri,
          resource,
        }),
      })
      assert.equal(fieldToken.status, 200, await fieldToken.clone().text())
      return fieldToken.json()
    }
    const field = await connectField()
    assert.equal(field.scope, 'visits:report_draft visits:day offline_access')
    const day = await mcp(
      'tools/call',
      { name: 'consultar_jornada', arguments: { day: '2026-12-03' } },
      field.access_token,
    )
    assert.equal(day.structuredContent?.visits[0].address, 'Calle Uno')
    assert.equal(
      (
        await mcp(
          'tools/call',
          { name: 'proponer_anotacion_parte', arguments: reportProposal },
          field.access_token,
        )
      ).isError,
      true,
    )
    assert.equal((await mcp('tools/call', lookup, field.access_token)).isError, true)
    assert.equal((await mcp('tools/call', workTool, field.access_token)).isError, true)
    const ownVisits = await mcp(
      'tools/call',
      { name: 'buscar_visitas_para_parte', arguments: { day: '2026-12-03' } },
      field.access_token,
    )
    assert.deepEqual(ownVisits.structuredContent, pending.structuredContent)
    const ownReport = await mcp(
      'tools/call',
      { name: 'preparar_parte_visita', arguments: reportProposal },
      field.access_token,
    )
    assert.equal(new URL(ownReport.structuredContent.reviewUrl).pathname, '/revision-parte')
    const otherReport = await mcp(
      'tools/call',
      { name: 'preparar_parte_visita', arguments: { ...reportProposal, visitId: otherTenant } },
      field.access_token,
    )
    assert.equal(otherReport.isError, true)
    async function renew(token) {
      const assertionProof =
        encode({ alg: 'RS256', kid, typ: 'JWT' }) +
        '.' +
        encode({
          iss: clientId,
          sub: clientId,
          aud: issuer,
          iat: now,
          exp: now + 60,
          jti: randomBytes(16).toString('base64url'),
        })
      return dispatch('/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: token,
          client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
          client_assertion:
            assertionProof +
            '.' +
            sign('RSA-SHA256', Buffer.from(assertionProof), privateKey).toString('base64url'),
          resource,
        }),
      })
    }
    assert.ok(field.refresh_token)
    const kv = await worker.getKVNamespace('OAUTH_KV')
    const grantKey = 'grant:' + field.refresh_token.split(':').slice(0, 2).join(':')
    const deadline = (await kv.get(grantKey, 'json')).expiresAt
    assert.ok(deadline <= Math.floor(Date.now() / 1000) + 90 * 86400)
    assert.ok(deadline > Math.floor(Date.now() / 1000) + 89 * 86400)
    const rotated = await renew(field.refresh_token)
    assert.equal(rotated.status, 200, await rotated.clone().text())
    const refreshed = await rotated.json()
    assert.notEqual(refreshed.refresh_token, field.refresh_token)
    assert.equal((await kv.get(grantKey, 'json')).expiresAt, deadline)
    assert.equal(refreshed.scope, field.scope)
    assert.equal((await mcp('tools/call', lookup, refreshed.access_token)).isError, true)
    const rejectedOrigin = await dispatch('/disconnect', {
      method: 'POST',
      headers: { Origin: 'https://example.invalid', Authorization: 'Bearer ' + jwt },
    })
    assert.equal(rejectedOrigin.status, 403)
    const missingIdentity = await dispatch('/disconnect', {
      method: 'POST',
      headers: { Origin: app },
    })
    assert.equal(missingIdentity.status, 401)
    assert.ok(await kv.get(grantKey), 'rejected requests must preserve the current grant')
    const disconnect = await dispatch('/disconnect', {
      method: 'POST',
      headers: { Origin: app, Authorization: 'Bearer ' + jwt },
    })
    assert.equal(disconnect.status, 200)
    assert.equal(await kv.get(grantKey), null)
    assert.equal((await renew(refreshed.refresh_token)).status, 400)

    const consentingAgain = await connectField()
    assert.ok(consentingAgain.refresh_token)
    liaAccess = false
    assert.equal((await renew(consentingAgain.refresh_token)).status, 400)
    liaAccess = true
    assert.equal(observed, 1)
  } finally {
    await worker.dispose()
  }
})
