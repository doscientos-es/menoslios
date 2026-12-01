import { describe, expect, it, vi } from 'vitest'

import { contactsFetch } from './safe-fetch'

describe('Google Contacts upstream requests', () => {
  it('uses the Workers-compatible redirect mode and refuses to forward credentials', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { Location: 'https://other.example/' },
      }),
    )
    await expect(
      contactsFetch(fetcher, 'https://supabase.example/user', {
        headers: { Authorization: 'Bearer test-token' },
      }),
    ).rejects.toThrow('Unexpected redirect')
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ redirect: 'manual', cache: 'no-store' })
  })
})
