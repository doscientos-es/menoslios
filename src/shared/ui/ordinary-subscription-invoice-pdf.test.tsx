import { renderToBuffer } from '@react-pdf/renderer'
import { describe, expect, it } from 'vitest'

import type { OrdinarySubscriptionInvoice } from '@/shared/lib/ordinary-subscription-invoice'

import { OrdinarySubscriptionInvoiceDocument } from './ordinary-subscription-invoice-pdf'

const party = {
  legal_name: 'Empresa de prueba',
  tax_id: 'B12345678',
  street: 'Calle de prueba',
  postal_code: '08001',
  city: 'Barcelona',
  province: 'Barcelona',
}

const ordinary: OrdinarySubscriptionInvoice = {
  number: 'ML-ORD-2027-000001',
  issueDate: '2027-01-01',
  type: 'ordinary',
  issuer: { ...party, legal_name: 'Emisor de prueba' },
  recipient: party,
  paidAt: '2027-01-01T11:00:00+01:00',
  startsAt: '2027-01-01T11:00:00+01:00',
  endsAt: '2027-02-01T11:00:00+01:00',
  concept: 'Suscripción mensual a Menos Líos',
  originalNetCents: 3500,
  netCents: 3400,
  vatPercent: 21,
  vatCents: 714,
  totalCents: 4114,
}

describe('PDF de factura ordinaria', () => {
  it('renders an independent PDF from the issued snapshot', async () => {
    const pdf = await renderToBuffer(<OrdinarySubscriptionInvoiceDocument invoice={ordinary} />)
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
    expect(pdf.length).toBeGreaterThan(2000)
  })
})
