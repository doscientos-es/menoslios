const challengePath = '/.well-known/openai-apps-challenge'

const headers = {
  'Cache-Control': 'no-store',
  'Content-Type': 'text/plain; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
}

/** Domain proof is public, exact and independent of customer authorization. */
export function openAiDomainChallengeResponse(request: Request, token: string | undefined) {
  if (new URL(request.url).pathname !== challengePath) return null
  if (!token || !/^[!-~]{1,2048}$/.test(token)) {
    return new Response(null, { status: 404, headers })
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, HEAD' } })
  }

  return new Response(request.method === 'HEAD' ? null : token, { headers })
}
