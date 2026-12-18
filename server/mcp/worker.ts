import OAuthProvider, {
  GrantType,
  OAuthError,
  type OAuthHelpers,
  type OAuthProviderOptions,
} from '@cloudflare/workers-oauth-provider'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { z } from 'zod'

import {
  consentApiPath,
  consentPagePath,
  isChatGptCallback,
  mcpOrigin,
  mcpEstimateReviewPath,
  mcpWorkReviewPath,
  oauthCallback,
  oauthClientId,
  validConsentHandle,
} from '../../src/shared/domain/mcp-consent'
import { mcpVisitReportReviewPath } from '../../src/shared/domain/mcp-visit-report'
import { workReviewRequestSchema } from '../../src/shared/domain/mcp-work-review'
import { dayOperations } from './day'
import {
  estimateReviewRequest,
  getEstimateReview,
  stageEstimateReview,
  type EstimateReviewStore,
} from './estimate-review'
import { createMenosLiosMcp, type MenosLiosMcpOperations } from './menoslios-mcp'
import { openAiDomainChallengeResponse } from './openai-domain-challenge'
import {
  appOrigin,
  maxPilotTokenSeconds,
  mcpMetadataPath,
  mcpResource,
  pilotGrantSchema,
  pilotScopes,
  readPilotConfig,
  remainingTokenSeconds,
  requestedReadScopes,
  type PilotEnv,
} from './pilot-config'
import { createPilotGrant, pilotReadOperations, userDatabase } from './pilot-supabase'
import {
  createVisitReportOperations,
  getVisitReportReview,
  visitReportReviewRequest,
} from './visit-report-review'
import { getWorkReview, stageWorkReview } from './work-review'

type WorkerEnv = PilotEnv & {
  OAUTH_PROVIDER?: OAuthHelpers
  OAUTH_KV: EstimateReviewStore
  MCP_OPENAI_DOMAIN_CHALLENGE?: string
  MCP_RATE_LIMITER: { limit: (options: { key: string }) => Promise<{ success: boolean }> }
}

const renewableGrant = pilotGrantSchema.extend({ renewal: z.string().min(8).max(4096).optional() })
const grantLifetime = 90 * 86400
const discoveryScopes = [...pilotScopes, 'offline_access']
const challenge = `Bearer resource_metadata="${mcpOrigin}${mcpMetadataPath}", scope="${discoveryScopes.join(' ')}"`
const bearerPattern = /^Bearer ([A-Za-z0-9._~-]+)$/i
const maxBodyBytes = 16_384

function json(value: unknown, status = 200, headers?: HeadersInit) {
  const resultHeaders = new Headers(headers)
  resultHeaders.set('Cache-Control', 'no-store')
  resultHeaders.set('Referrer-Policy', 'no-referrer')
  resultHeaders.set('X-Content-Type-Options', 'nosniff')
  return Response.json(value, { status, headers: resultHeaders })
}

function mediaType(request: Request) {
  return request.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase()
}

async function bodyText(request: Request) {
  if (!request.body) return null

  const body = request.body.getReader()
  const pieces: Uint8Array[] = []
  let length = 0
  for (;;) {
    const { done, value } = await body.read()
    if (done) break
    length += value.byteLength
    if (length > maxBodyBytes) {
      void body.cancel()
      return null
    }
    pieces.push(value)
  }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const piece of pieces) {
    bytes.set(piece, offset)
    offset += piece.byteLength
  }
  return new TextDecoder().decode(bytes)
}

async function parseBody(request: Request) {
  if (mediaType(request) !== 'application/json') return null
  const body = await bodyText(request)
  if (body === null) return null
  try {
    return JSON.parse(body) as unknown
  } catch {
    return null
  }
}

async function hasAllowedTokenClient(request: Request) {
  if (
    request.headers.has('Authorization') ||
    mediaType(request) !== 'application/x-www-form-urlencoded'
  ) {
    return false
  }
  const body = await bodyText(request)
  if (body === null) return false
  const form = new URLSearchParams(body)
  const ids = form.getAll('client_id')
  if (ids.length > 0) return ids.length === 1 && ids[0] === oauthClientId

  // private_key_jwt can omit client_id. This prefilter never authorizes a request:
  // the OAuth provider still checks the signed assertion, audience, binding and PKCE.
  const assertions = form.getAll('client_assertion')
  const payload = assertions[0]?.split('.')[1]
  if (assertions.length !== 1 || !payload) return false
  try {
    const decoded = JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/'))) as unknown
    return (
      !!decoded && typeof decoded === 'object' && 'iss' in decoded && decoded.iss === oauthClientId
    )
  } catch {
    return false
  }
}

const consentInput = z.discriminatedUnion('decision', [
  z.object({
    decision: z.literal('approve'),
    renewal: z.string().min(8).max(4096).optional(),
    billingAccess: z.boolean().optional(),
    dayAccess: z.boolean().optional(),
    visitWrite: z.boolean().optional(),
    companyId: z.string().uuid(),
    handle: z.string(),
  }),
  z.object({ decision: z.literal('deny'), handle: z.string() }),
])

const cors = {
  'Access-Control-Allow-Origin': appOrigin,
  'Access-Control-Allow-Credentials': 'true',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  Vary: 'Origin',
}

async function consentHandler(request: Request, env: WorkerEnv) {
  const oauth = env.OAUTH_PROVIDER
  const config = readPilotConfig(env)
  const url = new URL(request.url)
  if (!oauth || !config) return json({ error: 'unavailable' }, 503)

  if (url.pathname === '/authorize' && request.method === 'GET') {
    // Limit CIMD lookup to the known, exact OpenAI document before the helper can fetch it.
    if (
      url.searchParams.get('client_id') !== oauthClientId ||
      url.searchParams.get('redirect_uri') !== oauthCallback ||
      url.searchParams.get('code_challenge_method') !== 'S256'
    ) {
      return json({ error: 'invalid_oauth_request' }, 400)
    }

    try {
      const auth = await oauth.parseAuthRequest(request)
      if (!requestedReadScopes(auth.scope.filter((s) => s !== 'offline_access')))
        return json({ error: 'invalid_scope' }, 400)
      const consent = await oauth.beginConsent(auth)
      const target = new URL(consentPagePath, appOrigin)
      target.searchParams.set('handle', consent.handle)
      consent.headers.set('Location', target.href)
      consent.headers.set('Cache-Control', 'no-store')
      consent.headers.set('Referrer-Policy', 'no-referrer')
      return new Response(null, { status: 303, headers: consent.headers })
    } catch {
      return json({ error: 'invalid_oauth_request' }, 400)
    }
  }

  if (url.pathname === '/disconnect') {
    if (request.headers.get('Origin') !== appOrigin) return json({ error: 'invalid_origin' }, 403)
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    const jwt = bearerPattern.exec(request.headers.get('Authorization') ?? '')?.[1]
    if (request.method !== 'POST' || !jwt) return json({ error: 'unauthorized' }, 401, cors)
    const { data, error } = await userDatabase(config, jwt).auth.getUser(jwt)
    if (error || !data.user) return json({ error: 'unauthorized' }, 401, cors)
    const grantIds = []
    let cursor: string | undefined
    do {
      const grants = await oauth.listUserGrants(data.user.id, cursor ? { cursor } : undefined)
      for (const grant of grants.items) {
        if (grant.clientId === oauthClientId && grant.userId === data.user.id)
          grantIds.push(grant.id)
      }
      cursor = grants.cursor
    } while (cursor)
    for (const id of grantIds) await oauth.revokeGrant(id, data.user.id)
    return json({ revoked: true }, 200, cors)
  }
  if (url.pathname !== consentApiPath) return json({ error: 'not_found' }, 404)
  if (request.headers.get('Origin') !== appOrigin) return json({ error: 'invalid_origin' }, 403)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors)

  const result = consentInput.safeParse(await parseBody(request))
  if (!result.success || !validConsentHandle(result.data.handle)) {
    return json({ error: 'invalid_consent' }, 400, cors)
  }

  try {
    if (result.data.decision === 'deny') {
      const denied = await oauth.denyConsent(request, result.data.handle)
      const redirectTo = denied.headers.get('Location')
      if (!redirectTo || !isChatGptCallback(redirectTo)) {
        return json({ error: 'invalid_consent' }, 400, cors)
      }
      denied.headers.delete('Location')
      Object.entries(cors).forEach(([key, value]) => denied.headers.set(key, value))
      return json({ redirectTo }, 200, denied.headers)
    }

    const upstream = bearerPattern.exec(request.headers.get('Authorization') ?? '')?.[1]
    if (!upstream || upstream.length > 9000) return json({ error: 'sign_in_required' }, 401, cors)
    // Verify eligibility before consuming a one-use consent handle.
    const consent = result.data
    const grant = await createPilotGrant(
      config,
      result.data.companyId,
      upstream,
      pilotScopes.filter((scope) =>
        scope === 'billing:read'
          ? consent.billingAccess
          : scope === 'visits:day'
            ? consent.dayAccess
            : scope === 'visits:write'
              ? consent.dayAccess && consent.visitWrite
              : true,
      ),
    )
    if (!grant) return json({ error: 'company_access_denied' }, 403, cors)
    const approved = await oauth.approveConsent(request, result.data.handle)
    const scopes = requestedReadScopes(
      approved.request.scope.filter((s) => s !== 'offline_access'),
    )?.filter((scope) => grant.scopes.includes(scope))
    if (
      !scopes?.length ||
      (approved.request.scope.length > 0 &&
        approved.request.scope.every((s) => s === 'offline_access')) ||
      approved.request.clientId !== oauthClientId ||
      approved.request.redirectUri !== oauthCallback
    ) {
      return json({ error: 'invalid_consent' }, 400, cors)
    }
    const renewal = approved.request.scope.includes('offline_access') ? consent.renewal : undefined
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request,
      userId: grant.userId,
      metadata: {},
      scope: renewal ? [...scopes, 'offline_access'] : scopes,
      props: { ...grant, scopes, renewal },
      revokeExistingGrants: true,
    })
    if (!isChatGptCallback(redirectTo)) return json({ error: 'invalid_consent' }, 400, cors)
    Object.entries(cors).forEach(([key, value]) => approved.headers.set(key, value))
    return json({ redirectTo }, 200, approved.headers)
  } catch {
    return json({ error: 'consent_expired_or_unavailable' }, 400, cors)
  }
}

async function reviewHandler(
  request: Request,
  env: WorkerEnv,
  config: NonNullable<ReturnType<typeof readPilotConfig>>,
  kind: 'estimate' | 'work',
) {
  if (request.headers.get('Origin') !== appOrigin) return json({ error: 'invalid_origin' }, 403)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors)
  const upstream = bearerPattern.exec(request.headers.get('Authorization') ?? '')?.[1]
  if (!upstream || upstream.length > 9000) return json({ error: 'sign_in_required' }, 401, cors)
  const parser = kind === 'work' ? workReviewRequestSchema : estimateReviewRequest
  const input = parser.safeParse(await parseBody(request))
  if (!input.success) return json({ error: 'not_found' }, 404, cors)
  try {
    const readReview = kind === 'work' ? getWorkReview : getEstimateReview
    const proposal = await readReview(
      userDatabase(config, upstream),
      env.OAUTH_KV,
      input.data,
      upstream,
    )
    return proposal ? json(proposal, 200, cors) : json({ error: 'not_found' }, 404, cors)
  } catch {
    return json({ error: 'unavailable' }, 503, cors)
  }
}

async function visitReportReviewHandler(
  request: Request,
  env: WorkerEnv,
  config: NonNullable<ReturnType<typeof readPilotConfig>>,
) {
  if (request.headers.get('Origin') !== appOrigin) return json({ error: 'invalid_origin' }, 403)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors)
  const upstream = bearerPattern.exec(request.headers.get('Authorization') ?? '')?.[1]
  if (!upstream || upstream.length > 9000) return json({ error: 'sign_in_required' }, 401, cors)
  const input = visitReportReviewRequest.safeParse(await parseBody(request))
  if (!input.success) return json({ error: 'not_found' }, 404, cors)
  try {
    const proposal = await getVisitReportReview(
      userDatabase(config, upstream),
      env.OAUTH_KV,
      input.data,
      upstream,
    )
    return proposal ? json(proposal, 200, cors) : json({ error: 'not_found' }, 404, cors)
  } catch {
    return json({ error: 'unavailable' }, 503, cors)
  }
}

async function handleMcp(
  request: Request,
  operations: MenosLiosMcpOperations,
  grant?: z.infer<typeof pilotGrantSchema>,
  parsedBody?: unknown,
) {
  const server = createMenosLiosMcp(
    grant ?? { companyId: '', userId: '', scopes: [] },
    operations,
    {
      challenge,
      requireOAuth: !grant,
      discoverEstimateReview: true,
      discoverWorkReview: true,
      discoverOfficeReads: true,
      discoverClientWrites: true,
      discoverEstimateWrites: true,
      discoverVisitReportReview: true,
    },
  )
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true })
  await server.connect(transport)
  try {
    return await transport.handleRequest(request, { parsedBody })
  } finally {
    await server.close()
  }
}

const discoveryOperations: MenosLiosMcpOperations = {
  async searchClients() {
    throw new Error('Unauthorized')
  },
  async listAgenda() {
    throw new Error('Unauthorized')
  },
  async clientSummary() {
    throw new Error('Unauthorized')
  },
  async listAgendaPeriod() {
    throw new Error('Unauthorized')
  },
}

const providerOptions: OAuthProviderOptions<WorkerEnv> = {
  apiRoute: '/mcp',
  apiHandler: {
    async fetch(request: Request, env: WorkerEnv, ctx: { props?: unknown }) {
      const config = readPilotConfig(env)
      const grant = pilotGrantSchema.safeParse(ctx.props)
      if (!config || !grant.success || remainingTokenSeconds(grant.data.upstreamExpiresAt) <= 0) {
        return json({ error: 'invalid_token' }, 401, { 'WWW-Authenticate': challenge })
      }
      const database = userDatabase(config, grant.data.upstreamAccessToken)
      return handleMcp(
        request,
        {
          ...pilotReadOperations(database),
          prepareWork: (sessionGrant, proposal) =>
            stageWorkReview(database, env.OAUTH_KV, sessionGrant, proposal),
          day: dayOperations(database, env.OAUTH_KV),
          visitReports: createVisitReportOperations(database, env.OAUTH_KV),
          prepareEstimate: (sessionGrant, proposal) =>
            stageEstimateReview(database, env.OAUTH_KV, sessionGrant, proposal),
        },
        grant.data,
      )
    },
  },
  defaultHandler: { fetch: consentHandler },
  authorizeEndpoint: `${mcpOrigin}/authorize`,
  tokenEndpoint: `${mcpOrigin}/token`,
  clientIdMetadataDocumentEnabled: true,
  resourceMetadata: { resource: mcpResource, resource_name: 'Menos Líos' },
  scopesSupported: discoveryScopes,
  accessTokenTTL: maxPilotTokenSeconds,
  refreshTokenTTL: grantLifetime,
  async tokenExchangeCallback({ props, clientId, grantType, resource, requestedScope, env }) {
    const grant = renewableGrant.safeParse(props)
    if (
      clientId !== oauthClientId ||
      (grantType !== GrantType.AUTHORIZATION_CODE && grantType !== GrantType.REFRESH_TOKEN) ||
      resource !== mcpResource ||
      !grant.success
    ) {
      throw new OAuthError('invalid_grant', { description: 'Start a new Menos Líos connection.' })
    }
    let current = grant.data
    if (grantType === GrantType.REFRESH_TOKEN) {
      const config = readPilotConfig(env)
      const invalid = () =>
        new OAuthError('invalid_grant', { description: 'Reconnect Menos Líos.' })
      if (!config || !current.renewal) throw invalid()
      const response = await fetch(config.supabaseUrl + '/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        redirect: 'manual',
        headers: { apikey: config.publishableKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: current.renewal }),
        signal: AbortSignal.timeout(8000),
      })
      if (!response.ok) throw invalid()
      const rotated = z
        .object({
          access_token: z.string().min(20).max(9000),
          refresh_token: z.string().min(8).max(4096),
        })
        .safeParse(await response.json())
      if (!rotated.success) throw invalid()
      const next = await createPilotGrant(
        config,
        current.companyId,
        rotated.data.access_token,
        current.scopes,
      )
      if (
        !next ||
        next.userId !== current.userId ||
        next.scopes.length !== current.scopes.length ||
        !current.scopes.every((scope) => next.scopes.includes(scope))
      )
        throw invalid()
      current = { ...next, renewal: rotated.data.refresh_token }
    }
    const lifetime = remainingTokenSeconds(current.upstreamExpiresAt)
    const scopes = current.scopes.filter((scope) => requestedScope.includes(scope))
    if (lifetime < 60 || !scopes.length)
      throw new OAuthError('invalid_grant', { description: 'Start a new Menos Líos connection.' })
    return {
      accessTokenTTL: lifetime,
      // This TTL is absolute in the provider. Don't set refreshTokenIdleTTL on rotation.
      ...(grantType === GrantType.REFRESH_TOKEN
        ? { newProps: current }
        : { refreshTokenTTL: current.renewal ? grantLifetime : 0 }),
      accessTokenProps: pilotGrantSchema.parse({ ...current, scopes }),
    }
  },
}

const provider = new OAuthProvider<WorkerEnv>(providerOptions)
type WorkerContext = Parameters<OAuthProvider<WorkerEnv>['fetch']>[2]

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: WorkerContext) {
    const url = new URL(request.url)
    if (url.origin !== mcpOrigin) return json({ error: 'not_found' }, 404)
    const domainChallenge = openAiDomainChallengeResponse(request, env.MCP_OPENAI_DOMAIN_CHALLENGE)
    if (domainChallenge) return domainChallenge
    const config = readPilotConfig(env)
    if (!config) return json({ error: 'unavailable' }, 503)
    if (url.pathname === '/healthz') return json({ ok: true })

    const key = request.headers.get('CF-Connecting-IP') || 'unknown'
    const rate = await env.MCP_RATE_LIMITER.limit({ key })
    if (!rate.success) return json({ error: 'rate_limit' }, 429, { 'Retry-After': '60' })
    if (url.pathname === mcpEstimateReviewPath)
      return reviewHandler(request, env, config, 'estimate')
    if (url.pathname === mcpWorkReviewPath) return reviewHandler(request, env, config, 'work')
    if (url.pathname === mcpVisitReportReviewPath)
      return visitReportReviewHandler(request, env, config)

    if (url.pathname === '/mcp') {
      // ChatGPT discovers tool descriptors before asking the user for OAuth. No data handlers
      // run anonymously. All authenticated MCP methods still pass through the OAuth provider.
      if (request.method !== 'POST') {
        return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' })
      }
      const parsed = await parseBody(request.clone())
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return json({ error: 'invalid_request' }, 400)
      }
      if (!request.headers.has('Authorization')) {
        return handleMcp(request, discoveryOperations, undefined, parsed)
      }
    }

    if (
      url.pathname === '/token' &&
      request.method === 'POST' &&
      !(await hasAllowedTokenClient(request.clone()))
    ) {
      return json({ error: 'invalid_client' }, 401)
    }

    return provider.fetch(request, env, ctx)
  },
}
