import { describe, expect, it } from 'vitest'

import { createInvoicePublicLinkAttempt, invoicePublicLinkUrl } from './invoice-public-link'

describe('invoice public links', () => {
  it('creates a random bearer token and a 30-day expiry', () => {
    const start = Date.parse('2026-12-01T12:00:00.000Z')
    const attempt = createInvoicePublicLinkAttempt(start)

    expect(attempt.token).toMatch(/^[0-9a-f]{64}$/)
    expect(attempt.operationId).toMatch(/^[0-9a-f-]{36}$/)
    expect(Date.parse(attempt.expiresAt) - start).toBe(30 * 24 * 60 * 60 * 1000)
  })

  it('keeps the bearer token in the URL fragment, not the request path', () => {
    const url = new URL(invoicePublicLinkUrl('https://app.example.test', 'a'.repeat(64)))

    expect(url.pathname).toBe('/factura')
    expect(url.hash).toBe(`#${'a'.repeat(64)}`)
    expect(() => invoicePublicLinkUrl('https://app.example.test', 'invalid')).toThrow(
      'Enlace no válido.',
    )
  })
})
