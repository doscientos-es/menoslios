import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { after, before, test } from 'node:test'

import sharp from 'sharp'
import Stripe from 'stripe'

const secret = 'whsec_test_only'
const event = {
  id: 'evt_ABC123',
  object: 'event',
  account: 'acct_ABC123',
  livemode: false,
  type: 'checkout.session.completed',
  data: { object: { id: 'cs_test_ABC123' } },
}
const payload = JSON.stringify(event)
const signature = new Stripe('sk_test_placeholder').webhooks.generateTestHeaderString({
  payload,
  secret,
})

let mock
let worker
let probe
let workerUrl
let probeUrl
const events = []
const requests = []
const openIncidents = []
const tenant = '5c000000-0000-4000-8000-000000000001'
const versionId = '5c000000-0000-4000-8000-000000000002'
const visit = '5c000000-0000-4000-8000-000000000003'
const lease = '5c000000-0000-4000-8000-000000000004'
const pdfToken = 'a'.repeat(64)
const missingToken = 'b'.repeat(64)
const intakeToken = 'c'.repeat(64)
const revokedPdfToken = 'd'.repeat(64)
const appOrigin = 'https://app.example.test'
const digest = (key) => createHash('sha256').update(key).digest('hex')
const photoPath = `${tenant}/${visit}/image.png`
const pdfPath = `${tenant}/${versionId}.pdf`
const signedPdfPath = `/object/sign/visit-report-pdfs/${pdfPath}`
const signedPhotoPath = `/storage/v1/object/sign/visit-photos/${photoPath}`
const intakeLookups = []
const pdfLookups = []
const photo = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWNYffb96rPvGSAUAEJCCZ0WY1CJAAAAAElFTkSuQmCC',
  'base64',
)
let uploadedPdf
let completedJob
let invalidPhoto = false
let failWebhook = false
let mockError

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return server.address().port
}

async function freePort() {
  const server = createServer()
  const port = await listen(server)
  await new Promise((resolve) => server.close(resolve))
  return port
}

function startWorker(port, args) {
  return spawn(
    process.execPath,
    [
      'node_modules/wrangler/bin/wrangler.js',
      'dev',
      '--local',
      '--ip',
      '127.0.0.1',
      '--port',
      String(port),
      '--inspector-port',
      '0',
      '--show-interactive-dev-session=false',
      ...args,
    ],
    {
      env: {
        ...process.env,
        CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
        WRANGLER_SEND_METRICS: 'false',
      },
      stdio: 'ignore',
    },
  )
}

async function waitUntilReady(url, child) {
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw new Error('Wrangler stopped before starting')
    try {
      await fetch(`${url}/api/not_found`)
      return
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
  }
  throw new Error('Wrangler did not start')
}

before(
  async () => {
    const handleMockRequest = async (request, response) => {
      const url = new URL(request.url, 'http://localhost')
      const { pathname: path } = url
      requests.push(`${request.method} ${path}`)
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      const body = Buffer.concat(chunks)
      const json = (data) =>
        response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(data))
      // Permit validation of chat photos through the real Worker alias without calling a provider.
      if (path === '/auth/v1/user' && request.headers.authorization === 'Bearer chat-fixture')
        return json({ id: tenant })
      if (path === '/rest/v1/rpc/reserve_ai_request') return json('forbidden')
      if (path === '/rest/v1/rpc/platform_record_open_incident') {
        openIncidents.push(JSON.parse(body.toString()))
        return json(true)
      }
      if (path === '/rest/v1/rpc/receive_stripe_connect_event') {
        if (failWebhook) return response.writeHead(500).end()
        events.push(JSON.parse(body.toString()))
        return json(null)
      }
      if (path === '/rest/v1/rpc/guard_intervention_intake') {
        assert.equal(request.method, 'POST')
        assert.equal(request.headers.apikey, 'test-only')
        const input = JSON.parse(body.toString())
        intakeLookups.push(input)
        return json(input.p_token_hash === digest(intakeToken) ? { state: 'pending' } : null)
      }
      if (path === '/rest/v1/service_visit_report_shares') {
        const tokenHash = url.searchParams.get('token_hash')
        pdfLookups.push(tokenHash)
        const revoked = tokenHash === `eq.${digest(revokedPdfToken)}`
        if (!revoked && tokenHash !== `eq.${digest(pdfToken)}`) return json([])
        return json([
          {
            tenant_id: tenant,
            report_version_id: versionId,
            expires_at: '2099-01-01T00:00:00Z',
            revoked_at: revoked ? '2026-10-24T12:00:00Z' : null,
          },
        ])
      }
      if (path === '/rest/v1/rpc/claim_service_visit_report_pdf_job') {
        return json([{ tenant_id: tenant, report_version_id: versionId, lease_token: lease }])
      }
      if (path === '/rest/v1/rpc/finish_service_visit_report_pdf_job') {
        completedJob = JSON.parse(body.toString())
        return json(true)
      }
      if (path === '/rest/v1/service_visit_report_versions') {
        return json([
          {
            version: 1,
            closed_at: '2026-10-23T12:00:00Z',
            snapshot: {
              company: { name: 'Test' },
              client: { name: 'Test' },
              visit: { id: visit, title: 'Test' },
              report: { data: {} },
              photos: [{ storage_path: photoPath, phase: 'before' }],
            },
          },
        ])
      }
      if (path === '/functions/v1/public-visit-report') {
        assert.deepEqual(JSON.parse(body.toString()), { token: pdfToken })
        const origin = `http://127.0.0.1:${mock.address().port}`
        return json({
          version: 1,
          closedAt: '2026-10-23T12:00:00Z',
          company: { name: 'Empresa de prueba' },
          client: { name: 'Cliente ficticio' },
          visit: { title: 'Visita simulada', actualStartAt: '', actualEndAt: '' },
          location: null,
          asset: null,
          report: { notes: '', checklist: [], recommendations: '', nextActions: '' },
          measurements: [],
          activities: [],
          incidents: [],
          photos: [{ phase: 'before', caption: 'Foto de prueba', url: origin + signedPhotoPath }],
        })
      }
      if (
        path === `/storage/v1/object/authenticated/visit-photos/${photoPath}` ||
        path === signedPhotoPath
      ) {
        return response
          .writeHead(200, { 'content-type': 'image/png' })
          .end(invalidPhoto ? 'invalid' : photo)
      }
      if (path === `/storage/v1/object/info/visit-report-pdfs/${pdfPath}`) {
        return response.writeHead(uploadedPdf ? 200 : 404).end()
      }
      if (path === `/storage/v1${signedPdfPath}`) {
        if (request.method === 'GET' && uploadedPdf && url.searchParams.get('token') === 'fixture')
          return response.writeHead(200, { 'content-type': 'application/pdf' }).end(uploadedPdf)
        assert.equal(request.method, 'POST')
        assert.deepEqual(JSON.parse(body.toString()), { expiresIn: 60 })
        return json({ signedURL: `${signedPdfPath}?token=fixture` })
      }
      if (path === `/storage/v1/object/visit-report-pdfs/${pdfPath}`) {
        assert.equal(request.method, 'POST')
        assert.equal(request.headers['content-type'], 'application/pdf')
        uploadedPdf = body
        return json({})
      }
      response.writeHead(404).end()
    }
    mock = createServer((request, response) => {
      void handleMockRequest(request, response).catch((error) => {
        mockError = error
        response.destroy(error)
      })
    })
    const mockPort = await listen(mock)
    const port = await freePort()
    const probePort = await freePort()
    workerUrl = `http://127.0.0.1:${port}`
    probeUrl = `http://127.0.0.1:${probePort}`
    worker = startWorker(port, [
      '--var',
      'STRIPE_SECRET_KEY:sk_test_placeholder',
      '--var',
      `STRIPE_CONNECT_WEBHOOK_SECRET:${secret}`,
      '--var',
      'STRIPE_CONNECT_MODE:test',
      '--var',
      'STRIPE_CLIENT_ID:ca_Test123',
      '--var',
      `SUPABASE_URL:http://127.0.0.1:${mockPort}`,
      '--var',
      'SUPABASE_SERVICE_ROLE_KEY:test-only',
      '--var',
      'CRON_SECRET:test-only',
      '--var',
      `APP_URL:${appOrigin}`,
      '--var',
      'OPENAI_API_KEY:test-only',
    ])
    probe = startWorker(probePort, ['--config', 'cloudflare/wrangler.probe.jsonc'])
    await Promise.all([waitUntilReady(workerUrl, worker), waitUntilReady(probeUrl, probe)])
  },
  { timeout: 60000 },
)

after(async () => {
  worker?.kill()
  probe?.kill()
  if (mock?.listening) await new Promise((resolve) => mock.close(resolve))
  if (mockError) throw mockError
})

void test('Worker routes protect endpoints and do not serve the SPA for unknown APIs', async () => {
  assert.equal((await fetch(`${workerUrl}/api/not_found`)).status, 404)
  assert.equal((await fetch(`${workerUrl}/api/stripe_connect_authorize`)).status, 405)
  assert.equal(
    (await fetch(`${workerUrl}/api/visit_report_pdf_worker`, { method: 'POST' })).status,
    401,
  )
  for (const name of ['ai_chat', 'ai_suggestion']) {
    const response = await fetch(`${workerUrl}/api/${name}`, {
      method: 'POST',
      headers: { origin: 'https://app.example.test' },
    })
    assert.equal(response.status, 401)
  }
  const callback = await fetch(`${workerUrl}/api/stripe_connect_callback`, { redirect: 'manual' })
  assert.equal(callback.status, 303)
  assert.match(callback.headers.get('location'), /stripe=error/)
  const pdf = await fetch(`${workerUrl}/api/visit_report_pdf`, {
    method: 'POST',
    body: '{"token":"bad"}',
  })
  assert.equal(pdf.status, 404)
})

void test('the Worker validates an actual chat JPEG without calling the AI provider', async () => {
  const jpeg = await sharp({ create: { width: 32, height: 32, channels: 3, background: 'green' } })
    .jpeg()
    .toBuffer()
  const send = (data) =>
    fetch(`${workerUrl}/api/ai_chat`, {
      method: 'POST',
      headers: {
        origin: appOrigin,
        authorization: 'Bearer chat-fixture',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        tenantId: tenant,
        context: null,
        messages: [
          {
            id: 'u1',
            role: 'user',
            parts: [
              {
                type: 'file',
                mediaType: 'image/jpeg',
                url: `data:image/jpeg;base64,${data.toString('base64')}`,
              },
            ],
          },
        ],
      }),
    })
  const valid = await send(jpeg)
  assert.equal(valid.status, 403, JSON.stringify(await valid.json()))
  assert.ok(requests.includes('POST /rest/v1/rpc/reserve_ai_request'))
  const invalid = await send(photo)
  assert.equal(invalid.status, 400)
  assert.deepEqual(await invalid.json(), { error: 'invalid_attachment' })
})

void test('Stripe webhook verifies raw bytes and persists before acknowledging', async () => {
  const send = (body) =>
    fetch(`${workerUrl}/api/stripe_connect_webhook`, {
      method: 'POST',
      headers: { 'stripe-signature': signature },
      body,
    })
  assert.equal((await send(payload)).status, 200)
  assert.deepEqual(events, [{ p_event: event }])
  assert.equal((await send(`${payload} `)).status, 400)
  assert.equal(events.length, 1)
  failWebhook = true
  const failure = await send(payload)
  assert.equal(failure.status, 503)
  const reference = failure.headers.get('X-Menoslios-Reference')
  assert.match(reference, /^[0-9a-f-]{36}$/)
  failWebhook = false
  for (let i = 0; i < 40 && !openIncidents.length; i++)
    await new Promise((resolve) => setTimeout(resolve, 50))
  assert.deepEqual(openIncidents, [
    {
      p_tenant: null,
      p_area: 'stripe_connect',
      p_status: 503,
      p_reason: 'server_failure',
      p_upstream_status: 0,
      p_reference: reference,
    },
  ])
})

void test('workerd renders a PDF with transformed photo evidence', async () => {
  const response = await fetch(probeUrl)
  assert.equal(response.status, 200)
  const pdf = Buffer.from(await response.arrayBuffer())
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-')
  assert.ok(pdf.includes(Buffer.from('/Subtype /Image')))
})

void test('intervention check resolves an issued invitation locally, rejects unissued and wrong-origin requests', async () => {
  const check = (token, origin = appOrigin) =>
    fetch(`${workerUrl}/api/intervention-request/check`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: origin,
        'Sec-Fetch-Site': 'same-origin',
        'X-Request-Invitation': token,
      },
      body: '{}',
    })
  const allowed = await check(intakeToken)
  assert.equal(allowed.status, 200)
  assert.deepEqual(await allowed.json(), { available: true })
  assert.match(allowed.headers.get('cache-control'), /no-store/)
  const missing = await check(missingToken)
  assert.equal(missing.status, 404)
  assert.deepEqual(await missing.json(), { error: 'unavailable_link' })
  assert.equal(missing.headers.get('x-menoslios-reference'), null)
  const badOrigin = await check(intakeToken, 'https://other.example.test')
  assert.equal(badOrigin.status, 403)
  assert.deepEqual(await badOrigin.json(), { error: 'forbidden' })
  assert.deepEqual(
    intakeLookups,
    [intakeToken, missingToken].map((token) => ({
      p_token_hash: digest(token),
      p_op: null,
      p_with_photos: null,
    })),
  )
})

void test('PDF job downloads evidence, uploads the PDF and marks the job ready', async () => {
  const response = await fetch(`${workerUrl}/api/visit_report_pdf_worker`, {
    method: 'POST',
    headers: { authorization: 'Bearer test-only' },
  })
  assert.equal(response.status, 200, `Mock requests: ${requests.join(', ')}`)
  assert.deepEqual(await response.json(), { status: 'ready' })
  assert.equal(uploadedPdf.subarray(0, 5).toString(), '%PDF-')
  assert.ok(uploadedPdf.includes(Buffer.from('/Subtype /Image')))
  assert.deepEqual(completedJob, {
    p_report_version_id: versionId,
    p_lease_token: lease,
    p_ready: true,
    p_error_code: null,
  })
})

function requestPublicPdf(token) {
  return fetch(`${workerUrl}/api/visit_report_pdf`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  })
}

void test('public report renders, uploads and serves a real PDF when no cached object exists', async () => {
  uploadedPdf = undefined
  const start = requests.length
  const response = await requestPublicPdf(pdfToken)
  assert.equal(response.status, 200)
  assert.match(response.headers.get('cache-control'), /no-store/)
  const { url } = await response.json()
  assert.equal(
    url,
    `http://127.0.0.1:${mock.address().port}/storage/v1${signedPdfPath}?token=fixture&download=parte-de-visita.pdf`,
  )
  const download = await fetch(url)
  assert.equal(download.status, 200)
  assert.equal(download.headers.get('content-type'), 'application/pdf')
  const pdf = Buffer.from(await download.arrayBuffer())
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-')
  assert.ok(pdf.includes(Buffer.from('/Subtype /Image')))
  assert.deepEqual(pdf, uploadedPdf)
  assert.ok(requests.slice(start).includes('POST /functions/v1/public-visit-report'))

  const warm = requests.length
  const cached = await requestPublicPdf(pdfToken)
  assert.equal(cached.status, 200)
  assert.deepEqual(await cached.json(), { url })
  assert.ok(!requests.slice(warm).includes('POST /functions/v1/public-visit-report'))
  assert.ok(!requests.slice(warm).includes(`POST /storage/v1/object/visit-report-pdfs/${pdfPath}`))
})

void test('unissued and revoked report links do not touch storage or generate a PDF', async () => {
  const start = requests.length
  const lookupStart = pdfLookups.length
  for (const token of [missingToken, revokedPdfToken]) {
    const response = await requestPublicPdf(token)
    assert.equal(response.status, 404)
    assert.deepEqual(await response.json(), { error: 'not_found' })
    assert.equal(response.headers.get('x-menoslios-reference'), null)
  }
  assert.deepEqual(requests.slice(start), [
    'GET /rest/v1/service_visit_report_shares',
    'GET /rest/v1/service_visit_report_shares',
  ])
  assert.deepEqual(
    pdfLookups.slice(lookupStart),
    [missingToken, revokedPdfToken].map((token) => `eq.${digest(token)}`),
  )
})

void test('PDF job retries when the photo cannot be transformed', async () => {
  uploadedPdf = undefined
  invalidPhoto = true
  const response = await fetch(`${workerUrl}/api/visit_report_pdf_worker`, {
    method: 'POST',
    headers: { authorization: 'Bearer test-only' },
  })
  assert.deepEqual(await response.json(), { status: 'retry' })
  assert.equal(uploadedPdf, undefined)
  assert.equal(completedJob.p_ready, false)
  assert.equal(completedJob.p_error_code, 'render_failed')
})

void test('the Worker advertises dictation to authenticated clients, but denied tenants never reach transcription', async () => {
  const options = { origin: appOrigin, authorization: 'Bearer chat-fixture' }
  const capability = await fetch(`${workerUrl}/api/ai_chat`, { headers: options })
  assert.equal(capability.status, 200)
  assert.deepEqual(await capability.json(), { audioAllowed: true, dictationAllowed: true })

  const send = (data) =>
    fetch(`${workerUrl}/api/ai_chat`, {
      method: 'POST',
      headers: { ...options, 'content-type': 'application/json' },
      body: JSON.stringify({
        mode: 'dictation',
        tenantId: tenant,
        audio: `data:audio/wav;base64,${data.toString('base64')}`,
      }),
    })
  const wav = Buffer.from(
    '524946462600000057415645666d74201000000001000100803e0000007d00000200100064617461020000000000',
    'hex',
  )
  const totalBefore = requests.filter(
    (entry) => entry === 'POST /rest/v1/rpc/reserve_ai_request',
  ).length
  const malformed = await send(Buffer.from('audio ficticio'))
  assert.equal(malformed.status, 400)
  assert.deepEqual(await malformed.json(), { error: 'invalid_attachment' })
  assert.equal(
    requests.filter((entry) => entry === 'POST /rest/v1/rpc/reserve_ai_request').length,
    totalBefore,
  )
  const denied = await send(wav)
  assert.equal(denied.status, 403)
  assert.deepEqual(await denied.json(), { error: 'forbidden' })
  assert.equal(
    requests.filter((entry) => entry === 'POST /rest/v1/rpc/reserve_ai_request').length,
    totalBefore + 1,
  )
})
