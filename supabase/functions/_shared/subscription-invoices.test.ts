import { afterEach, describe, expect, it, vi } from 'vitest'

import { handoffResult, prepareCharge } from './subscription-invoices'

describe('subscription invoice handoff', () => {
  it('keeps the invoice link when the response includes a number and HTTPS link', () => {
    expect(
      handoffResult({
        status: 'sent',
        invoiceNumber: 'TEST-001',
        portalUrl: 'https://example.test/invoice',
      }),
    ).toEqual({
      status: 'sent',
      number: 'TEST-001',
      url: 'https://example.test/invoice',
    })
  })

  it.each([
    { status: 'sent', invoiceNumber: 'TEST-001' },
    {
      status: 'email_pending',
      invoiceNumber: 'TEST-001',
      portalUrl: 'http://example.test/invoice',
    },
    { status: 'email_review', invoiceNumber: '', portalUrl: 'https://example.test/invoice' },
    { status: 'unknown' },
  ])('retries when the response cannot be recorded ($status)', (reply) => {
    expect(handoffResult(reply)).toEqual({ status: 'retrying', number: null, url: null })
  })

  it('keeps a fiscal review state without requiring an invoice link', () => {
    expect(handoffResult({ status: 'fiscal_review' })).toEqual({
      status: 'fiscal_review',
      number: null,
      url: null,
    })
  })
})

describe('ordinary invoice payment preflight', () => {
  afterEach(() => vi.unstubAllGlobals())

  const profile = {
    legal_name: 'Empresa de prueba',
    tax_id: 'B12345678',
    street: 'Calle de prueba',
    postal_code: '08001',
    city: 'Barcelona',
    province: 'Barcelona',
    email: 'test@example.test',
  }

  const preflight = (mode: string, status = 'ready') => {
    const maybeSingle = vi.fn().mockResolvedValue({ data: profile })
    const client = {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }),
      rpc: vi.fn().mockResolvedValue({ data: { status } }),
    } as unknown as Parameters<typeof prepareCharge>[0]
    const admin = { rpc: vi.fn().mockResolvedValue({ data: mode }) } as unknown as typeof client
    return { client, admin }
  }

  it('avoids Backoffice only with ordinary mode ready and an eligible customer', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const { client, admin } = preflight('ready')
    await expect(prepareCharge(client, 'tenant', admin)).resolves.toEqual({
      profile,
      invoiceMode: 'ready',
    })
    expect(admin.rpc).toHaveBeenCalledWith('ordinary_subscription_mode')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('never opens a payment if independent issuance or territorial tax is unconfigured', async () => {
    const badIssuer = preflight('unconfigured')
    await expect(prepareCharge(badIssuer.client, 'tenant', badIssuer.admin)).resolves.toEqual({
      message: expect.stringContaining('No se ha iniciado ningún cobro'),
    })
    const outsideTax = preflight('ready', 'outside_iva')
    await expect(prepareCharge(outsideTax.client, 'tenant', outsideTax.admin)).resolves.toEqual({
      message: expect.stringContaining('No se ha iniciado ningún cobro'),
    })
  })
})
