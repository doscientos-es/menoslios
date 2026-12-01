/** Do not forward credentials through redirects, including on Cloudflare Workers. */
export async function contactsFetch(
  fetcher: typeof fetch,
  input: RequestInfo | URL,
  init?: RequestInit,
) {
  const response = await fetcher(input, { ...init, cache: 'no-store', redirect: 'manual' })
  if (response.status >= 300 && response.status < 400) throw new Error('Unexpected redirect')
  return response
}
