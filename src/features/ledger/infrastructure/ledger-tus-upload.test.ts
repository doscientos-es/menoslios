import { createServer } from 'node:http'

import type { Upload as TusUpload } from 'tus-js-client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { uploadLedgerFileInChunks } from './ledger-tus-upload'
import { resumableLedgerChunkSize } from './ledger-upload-checkpoint'

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }))
vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({ auth: { getSession: mocks.getSession } }),
}))
vi.mock('tus-js-client', async (load) => {
  const { Upload } = await load<{ Upload: typeof TusUpload }>()
  return {
    // The test uses the real TUS protocol and Node HTTP stack, reading a native File by chunks.
    Upload: class extends Upload {
      constructor(file: File, options: ConstructorParameters<typeof Upload>[1]) {
        super(file, {
          ...options,
          fileReader: {
            openFile: async () => ({
              size: file.size,
              slice: async (start, end) => ({
                value: Buffer.from(await file.slice(start, end).arrayBuffer()),
                done: start >= file.size,
              }),
              close: () => undefined,
            }),
          },
        })
      }
    },
  }
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetAllMocks()
})

describe('resuming a large ledger attachment', () => {
  it('resumes from the server-accepted offset on a new upload instance', async () => {
    const path = '/storage/v1/upload/resumable'
    const requests: { method: string | undefined; url: string | undefined; offset: number }[] = []
    const bodies: number[] = []
    let offset = 0
    let transientHeadFailure = true
    const first = new AbortController()
    const file = new File([new Uint8Array(resumableLedgerChunkSize + 10)], 'ticket.pdf', {
      type: 'application/pdf',
    })
    // A cached URL on a different host must be ignored, not sent credentials.
    let uploadUrl = 'https://unrelated.invalid/storage/v1/upload/resumable/object'
    const server = createServer((request, response) => {
      requests.push({ method: request.method, url: request.url, offset })
      // Reject any transport that drops RLS credentials or enables overwriting.
      if (
        request.headers.authorization !== 'Bearer test-credential' ||
        request.headers['x-upsert'] !== 'false'
      ) {
        response.writeHead(401).end()
        return
      }
      if (request.method === 'POST' && request.url === path) {
        response.writeHead(201, { Location: `${path}/object` }).end()
      } else if (request.method === 'HEAD') {
        if (transientHeadFailure) {
          transientHeadFailure = false
          response.writeHead(503).end()
          return
        }
        response
          .writeHead(200, {
            'Upload-Offset': offset,
            'Upload-Length': file.size,
          })
          .end()
      } else if (
        request.method === 'PATCH' &&
        Number(request.headers['upload-offset']) === offset
      ) {
        let bytes = 0
        request.on('data', (data: Buffer) => {
          bytes += data.length
        })
        request.on('end', () => {
          bodies.push(bytes)
          offset += bytes
          // The server accepted this chunk but the tab closed before the response reached it.
          if (offset === resumableLedgerChunkSize) {
            first.abort()
            response.destroy()
            return
          }
          response.writeHead(204, { 'Upload-Offset': offset }).end()
        })
      } else {
        response.writeHead(400).end()
      }
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    try {
      const address = server.address()
      if (!address || typeof address === 'string') throw new Error('Missing local server')
      vi.stubEnv('VITE_SUPABASE_URL', `http://127.0.0.1:${address.port}`)
      vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'test-publishable-key')
      mocks.getSession.mockResolvedValue({
        data: { session: { user: { id: 'alice' }, access_token: 'test-credential' } },
      })

      const input = {
        userId: 'alice',
        file,
        path: 'team/entry/generated-id_ticket.pdf',
        onUrl: (url: string) => {
          uploadUrl = url
        },
      }
      await expect(
        uploadLedgerFileInChunks({ ...input, uploadUrl, signal: first.signal }),
      ).rejects.toMatchObject({ name: 'AbortError' })
      expect(uploadUrl).toContain(`${path}/object`)

      await uploadLedgerFileInChunks({ ...input, uploadUrl })
      expect(bodies).toEqual([resumableLedgerChunkSize, 10])
      expect(requests.map(({ method, offset }) => [method, offset])).toEqual([
        ['POST', 0],
        ['PATCH', 0],
        ['HEAD', resumableLedgerChunkSize],
        ['HEAD', resumableLedgerChunkSize],
        ['PATCH', resumableLedgerChunkSize],
      ])
      expect(offset).toBe(file.size)
    } finally {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })
})
