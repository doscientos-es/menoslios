import { afterEach, expect, it, vi } from 'vitest'

import {
  ledgerUploadExpiration,
  makeLedgerUploadFingerprint,
  readLedgerUploadCheckpoint,
  saveLedgerUploadCheckpoint,
} from './ledger-upload-checkpoint'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('only stores a checkpoint for the same account, company, entry and tab until expiry', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const values = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => values.get(key),
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  })
  const scope = { userId: 'user-A', tenantId: 'company-A', id: 'entry-A' }
  const file = new File(['secret PDF'], 'private-name.pdf', { type: 'application/pdf' })
  const fingerprint = await makeLedgerUploadFingerprint(file)
  const checkpoint = {
    attachmentId: '00000000-0000-4000-8000-000000000001',
    fingerprint,
    expiresAt: ledgerUploadExpiration(),
    uploadUrl: null,
  }
  expect(saveLedgerUploadCheckpoint(scope, checkpoint)).toBe(true)
  expect([...values.values()][0]).not.toMatch(/secret PDF|private-name/)
  expect(readLedgerUploadCheckpoint(scope)).toEqual(checkpoint)
  expect(readLedgerUploadCheckpoint({ ...scope, userId: 'user-B' })).toBe(null)
  expect(readLedgerUploadCheckpoint({ ...scope, tenantId: 'company-B' })).toBe(null)
  expect(readLedgerUploadCheckpoint({ ...scope, id: 'entry-B' })).toBe(null)
  expect(
    await makeLedgerUploadFingerprint(new File(['second PDF'], file.name, { type: file.type })),
  ).not.toBe(fingerprint)
  vi.setSystemTime(checkpoint.expiresAt)
  expect(readLedgerUploadCheckpoint(scope)).toBe(null)
  expect(values.size).toBe(0)
})
