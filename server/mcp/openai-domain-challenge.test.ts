import { describe, expect, it } from 'vitest'

import { openAiDomainChallengeResponse } from './openai-domain-challenge'

const url = 'https://mcp.menoslios.com/.well-known/openai-apps-challenge'
const proof = 'synthetic-proof_A12'

describe('OpenAI domain proof', () => {
  it('only handles its exact path', () => {
    expect(openAiDomainChallengeResponse(new Request(url + '/'), proof)).toBeNull()
    expect(
      openAiDomainChallengeResponse(new Request('https://mcp.menoslios.com/mcp'), proof),
    ).toBeNull()
  })

  it('serves the exact token without caching and supports HEAD', async () => {
    const get = openAiDomainChallengeResponse(new Request(url), proof)
    expect(get?.status).toBe(200)
    expect(get?.headers.get('Content-Type')).toBe('text/plain; charset=utf-8')
    expect(get?.headers.get('Cache-Control')).toBe('no-store')
    expect(await get?.text()).toBe(proof)
    const head = openAiDomainChallengeResponse(new Request(url, { method: 'HEAD' }), proof)
    expect(head?.status).toBe(200)
    expect(await head?.text()).toBe('')
  })

  it('has no public proof until configured and rejects other methods', async () => {
    for (const token of [undefined, '', ' padded ', 'invalid\nproof']) {
      const result = openAiDomainChallengeResponse(new Request(url), token)
      expect(result?.status).toBe(404)
      expect(await result?.text()).toBe('')
    }
    const result = openAiDomainChallengeResponse(new Request(url, { method: 'POST' }), proof)
    expect(result?.status).toBe(405)
    expect(result?.headers.get('Allow')).toBe('GET, HEAD')
    expect(await result?.text()).toBe('')
  })
})
