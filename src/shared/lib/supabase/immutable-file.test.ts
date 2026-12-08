import { createSupabaseFileStorage } from '@doscientos/files-supabase'
import { createClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'

import { uploadImmutableFile } from './immutable-file'

const path = 'test-tenant/test-visit/test-photo.jpg'
const input = { path, body: new Uint8Array([0xff, 0xd8]), contentType: 'image/jpeg' }

function storageReturning(status: number, code: string) {
  const details = code === '409' ? { statusCode: code } : { code }
  const fetch = vi.fn<typeof globalThis.fetch>(async () =>
    Response.json({ ...details, message: 'Test Storage response' }, { status }),
  )
  const client = createClient('https://storage.example.test', 'test-publishable-key', {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch },
  })
  return { fetch, storage: createSupabaseFileStorage(client, { bucket: 'visit-photos' }) }
}

describe('uploadImmutableFile', () => {
  it.each([
    [409, 'KeyAlreadyExists'],
    [409, '409'],
    [400, '409'],
  ])('reuses the exact object when Storage reports a conflict (%i, %s)', async (status, code) => {
    const { fetch, storage } = storageReturning(status, code)

    await expect(uploadImmutableFile(storage, input)).resolves.toBeUndefined()
    expect(fetch).toHaveBeenCalledOnce()
    const [url, options] = fetch.mock.calls[0] ?? []
    expect(url).toBe('https://storage.example.test/storage/v1/object/visit-photos/' + path)
    expect(new Headers(options?.headers).get('x-upsert')).toBe('false')
  })

  it.each([
    [403, '409'],
    [404, 'NoSuchKey'],
    [409, 'BucketAlreadyExists'],
  ])('does not mask other failures (%i, %s)', async (status, code) => {
    const { storage } = storageReturning(status, code)

    await expect(uploadImmutableFile(storage, input)).rejects.toMatchObject({
      code: 'provider_error',
      cause: { status },
    })
  })
})
