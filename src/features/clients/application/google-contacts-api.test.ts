import { afterEach, expect, it, vi } from 'vitest'

import { contactsStatus } from './google-contacts-api'

vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'test-token' } }, error: null }),
    },
  }),
}))

afterEach(() => vi.unstubAllGlobals())

it('sends same-origin requests in cors mode so the server can validate Origin under no-referrer', async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ enabled: true, connected: false }))
  vi.stubGlobal('fetch', fetcher)
  await expect(contactsStatus('tenant')).resolves.toEqual({ enabled: true, connected: false })
  expect(fetcher).toHaveBeenCalledWith(
    '/api/google-contacts/session',
    expect.objectContaining({
      method: 'POST',
      mode: 'cors',
      redirect: 'error',
    }),
  )
})
