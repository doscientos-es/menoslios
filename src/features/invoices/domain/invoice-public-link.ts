const tokenPattern = /^[0-9a-f]{64}$/

function toHex(bytes: Uint8Array) {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function createInvoicePublicLinkAttempt(now = Date.now()) {
  return {
    token: toHex(crypto.getRandomValues(new Uint8Array(32))),
    operationId: crypto.randomUUID(),
    expiresAt: new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString(),
  }
}

export type InvoicePublicLinkAttempt = ReturnType<typeof createInvoicePublicLinkAttempt>

export function invoicePublicLinkUrl(origin: string, token: string) {
  if (!tokenPattern.test(token)) throw new Error('Enlace no válido.')
  const url = new URL('/factura', origin)
  url.hash = token
  return url.toString()
}
