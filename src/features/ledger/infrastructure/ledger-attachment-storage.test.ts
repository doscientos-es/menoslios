import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  listLedgerAttachments,
  readLedgerUploadCheckpoint,
  removeLedgerAttachment,
  uploadLedgerAttachment,
} from './ledger-attachment-storage'

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  list: vi.fn(),
  upload: vi.fn(),
  exists: vi.fn(),
  remove: vi.fn(),
  tus: vi.fn(),
}))
vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({ storage: { from: mocks.from } }),
}))

vi.mock('./ledger-tus-upload', () => ({ uploadLedgerFileInChunks: mocks.tus }))

const entry = { tenantId: 'tenant-1', id: 'entry-1' }
const receipt = {
  id: '00000000-0000-4000-8000-000000000001',
  file: new File(['%PDF-1.7'], '../../Albarán y factura.html', { type: 'application/pdf' }),
}
const key = `${receipt.id}_Albaran-y-factura.pdf`

beforeEach(() => {
  vi.resetAllMocks()
  mocks.from.mockReturnValue(mocks)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ledger attachment storage', () => {
  it('finds a completed large object after a lost response and stays bound to its original key', async () => {
    const values = new Map<string, string>()
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => values.get(key),
      setItem: (key: string, value: string) => void values.set(key, value),
      removeItem: (key: string) => void values.delete(key),
    })
    const scope = { ...entry, userId: 'original-user' }
    const bytes = new Uint8Array(7 * 1024 * 1024)
    const file = new File([bytes], receipt.file.name, { type: 'application/pdf' })
    const pending = { id: receipt.id, file }
    mocks.tus.mockImplementationOnce(async ({ onUrl }) => {
      onUrl('https://example.test/storage/v1/upload/resumable/test-upload')
      throw new Error('Final response lost')
    })
    mocks.exists.mockResolvedValueOnce({ data: false, error: 'Network lost' })

    await expect(uploadLedgerAttachment(entry, pending, scope)).rejects.toThrow('No se confirmó')
    expect(readLedgerUploadCheckpoint(scope)?.attachmentId).toBe(receipt.id)
    const reshuffled = { ...pending, id: '00000000-0000-4000-8000-000000000002' }
    bytes[0] = 1
    const otherFile = new File([bytes], file.name, { type: file.type })
    await expect(
      uploadLedgerAttachment(entry, { ...reshuffled, file: otherFile }, scope),
    ).rejects.toThrow('mismo archivo')

    mocks.exists.mockResolvedValueOnce({ data: true, error: null })
    await uploadLedgerAttachment(entry, reshuffled, scope)
    expect(mocks.tus).toHaveBeenCalledOnce()
    expect(mocks.exists).toHaveBeenLastCalledWith(`tenant-1/entry-1/${key}`)
    expect(readLedgerUploadCheckpoint(scope)).toBeNull()
  })

  it('uses an immutable safe filename under the entry and reuses it after a lost response', async () => {
    mocks.upload.mockResolvedValue({ error: { message: 'response unavailable' } })
    mocks.exists.mockResolvedValue({ data: true })
    await uploadLedgerAttachment(entry, receipt)
    expect(mocks.from).toHaveBeenCalledWith('ledger-attachments')
    expect(mocks.upload).toHaveBeenCalledWith(`tenant-1/entry-1/${key}`, receipt.file, {
      contentType: 'application/pdf',
      upsert: false,
      cacheControl: '3600',
    })
    expect(mocks.exists).toHaveBeenCalledWith(`tenant-1/entry-1/${key}`)

    mocks.exists.mockResolvedValue({ data: false })
    await expect(uploadLedgerAttachment(entry, receipt)).rejects.toThrow('No se pudo subir')
  })

  it('lists all pages of files and never treats an empty deletion as success', async () => {
    const firstPage = Array.from({ length: 100 }, () => ({ id: 'object', name: key }))
    mocks.list
      .mockResolvedValueOnce({ error: null, data: firstPage })
      .mockResolvedValueOnce({ error: null, data: [{ id: 'last', name: key }] })
    const attachments = await listLedgerAttachments(entry)
    expect(attachments).toHaveLength(101)
    const lastAttachment = attachments[100]
    expect(lastAttachment).toEqual({ name: 'Albaran-y-factura.pdf', key })
    expect(mocks.list).toHaveBeenLastCalledWith(
      'tenant-1/entry-1',
      expect.objectContaining({ offset: 100 }),
    )
    mocks.remove.mockResolvedValue({ error: null, data: [] })
    if (!lastAttachment) throw new Error('Missing attachment from the second page')
    await expect(removeLedgerAttachment(entry, lastAttachment)).rejects.toThrow(
      'No se pudo eliminar',
    )
    expect(mocks.remove).toHaveBeenCalledWith([`tenant-1/entry-1/${key}`])
  })
})
