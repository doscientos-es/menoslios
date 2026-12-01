import { describe, expect, it } from 'vitest'

import {
  isSupplierEmail,
  isValidSupplierContact,
  supplierOrderMailto,
  supplierPhoneHref,
} from './supplier-order'

describe('supplierOrderMailto', () => {
  const order = {
    email: 'compras@example.com',
    supplierName: 'Proveedor & Cía.',
    companyName: 'Empresa',
    estimateNumber: 'P-2026-001',
    lines: [{ name: 'Tubo', sku: 'A&B', unit: 'm', missingQuantity: 2.5 }],
  }

  it('prepares a safely encoded email containing the missing quantity and reference', () => {
    const url = supplierOrderMailto(order)
    expect(url).toMatch(/^mailto:compras%40example\.com\?/)
    const query = new URLSearchParams(url?.split('?')[1])
    expect(query.get('subject')).toContain('P-2026-001')
    expect(query.get('body')).toContain('Tubo (ref. A&B): 2,5 m')
    expect(query.get('body')).toContain('Proveedor & Cía.')
  })

  it('does not create an email link without a valid recipient or material', () => {
    expect(supplierOrderMailto({ ...order, email: 'invalid?bcc=other@example.com' })).toBeNull()
    expect(supplierOrderMailto({ ...order, email: '' })).toBeNull()
    expect(supplierOrderMailto({ ...order, lines: [] })).toBeNull()
  })
})

describe('supplier contact details', () => {
  it('accepts complete international email domains and rejects incomplete ones', () => {
    expect(isSupplierEmail('compras@proveedor.museum')).toBe(true)
    expect(isSupplierEmail('compras@proveedor.c')).toBe(false)
    expect(isSupplierEmail('')).toBe(false)
  })

  it('creates phone links only for reasonable numeric phone numbers', () => {
    expect(supplierPhoneHref('+34 (612) 345-678')).toBe('tel:+34612345678')
    expect(supplierPhoneHref('612 345 678')).toBe('tel:+34612345678')
    expect(supplierPhoneHref('600-ABC-456')).toBeNull()
    expect(supplierPhoneHref('1'.repeat(20))).toBeNull()
  })

  it('validates optional supplier contact fields together before saving', () => {
    expect(isValidSupplierContact({ email: '', phone: '' })).toBe(true)
    expect(isValidSupplierContact({ email: 'compras@proveedor.c', phone: '' })).toBe(false)
    expect(isValidSupplierContact({ email: '', phone: '600-ABC-456' })).toBe(false)
  })
})
