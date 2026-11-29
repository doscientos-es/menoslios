import { describe, expect, it, vi } from 'vitest'

import { recordFinalFailure } from '../cloudflare/open-incidents.js'
import { newIncidentReference } from '../server/incident-reference'
import { reportPublicFailure } from '../server/public-error-diagnostics'

const key = 'sb_secret_synthetic_fixture'
const env = { SUPABASE_URL: 'https://supabase.invalid', SUPABASE_SERVICE_ROLE_KEY: key }

function fixture() {
  const tasks = []
  const ctx = { waitUntil: (promise) => tasks.push(promise) }
  const fetcher = vi.fn(async () => Response.json(true))
  return { ctx, fetcher, tasks }
}

describe('final Worker failure recorder', () => {
  it('reports verified company only via a server-generated matched reference', async () => {
    const { ctx, fetcher, tasks } = fixture()
    const tenant = '10000000-0000-4000-8000-000000000001'
    const ref = newIncidentReference({ area: 'ai_chat', reason: 'ai_unavailable', tenant })
    const response = Response.json(
      { secretFixture: 'should not be recorded' },
      {
        status: 503,
        headers: { 'X-Menoslios-Reference': ref },
      },
    )
    expect(recordFinalFailure('/api/ai_chat', response, env, ctx, fetcher)).toBe(response)
    await Promise.all(tasks)
    const [url, options] = fetcher.mock.calls[0]
    expect(url.pathname).toBe('/rest/v1/rpc/platform_record_open_incident')
    expect(options.headers).not.toHaveProperty('Authorization')
    expect(JSON.parse(options.body)).toEqual({
      p_area: 'ai_chat',
      p_tenant: tenant,
      p_reason: 'ai_unavailable',
      p_reference: ref,
      p_status: 503,
      p_upstream_status: 0,
    })
    expect(await response.json()).toEqual({ secretFixture: 'should not be recorded' })
  })

  it('keeps an unverified failure unassigned and does not count 4xx or unknown routes', async () => {
    const { ctx, fetcher, tasks } = fixture()
    const ref = newIncidentReference({
      area: 'ai_chat',
      reason: 'ai_unavailable',
      tenant: 'unused',
    })
    const notFound = new Response(null, { status: 404 })
    const error = new Response(null, { status: 502, headers: { 'X-Menoslios-Reference': ref } })
    expect(recordFinalFailure('/api/ai_chat', notFound, env, ctx, fetcher)).toBe(notFound)
    expect(recordFinalFailure('/api/other', error, env, ctx, fetcher)).toBe(error)
    const result = recordFinalFailure('/api/public-pricing', error, env, ctx, fetcher)
    expect(result.headers.get('X-Menoslios-Reference')).not.toBe(ref)
    await Promise.all(tasks)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({
      p_tenant: null,
      p_reason: 'server_failure',
    })
  })

  it('counts both final responses even if the warning is sampled and tolerates recorder loss', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { ctx, fetcher, tasks } = fixture()
    fetcher.mockRejectedValueOnce(new Error('fake upstream unavailable'))
    const ref = reportPublicFailure('customer_portal', 'upstream_http', 504)
    const repeat = reportPublicFailure('customer_portal', 'upstream_http', 504)
    expect(repeat).toBe(ref)
    for (const reference of [ref, repeat]) {
      const response = new Response(null, {
        status: 502,
        headers: { 'X-Menoslios-Reference': reference },
      })
      expect(recordFinalFailure('/api/customer_portal', response, env, ctx, fetcher)).toBe(response)
    }
    await Promise.all(tasks)
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({
      p_reason: 'upstream_http',
      p_upstream_status: 504,
    })
    vi.restoreAllMocks()
  })
})
