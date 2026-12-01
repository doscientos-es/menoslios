import { describe, expect, it } from 'vitest'

import { validWorkerDocumentId, validWorkerPhone } from './worker-personal-data'

describe('worker personal data validation', () => {
  it('requires a reasonable generic document identifier without Spanish checksum rules', () => {
    expect(validWorkerDocumentId('12345678Z')).toBe(true)
    expect(validWorkerDocumentId(' DE-123 456 ')).toBe(true)
    expect(validWorkerDocumentId('')).toBe(false)
    expect(validWorkerDocumentId('ID/123')).toBe(false)
    expect(validWorkerDocumentId('X'.repeat(41))).toBe(false)
  })

  it('allows an empty optional phone but rejects letters and unreasonable lengths', () => {
    expect(validWorkerPhone('')).toBe(true)
    expect(validWorkerPhone('+44 20 7946 0958')).toBe(true)
    expect(validWorkerPhone('600-ABC-456')).toBe(false)
    expect(validWorkerPhone('1'.repeat(16))).toBe(false)
  })
})
