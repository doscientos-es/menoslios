import { describe, expect, it } from 'vitest'

import { invoiceReminderFacts, invoiceReminderMessage } from './invoice-reminder'

const invoice = {
  number: '2026-019',
  totalCents: 32500,
  paidCents: 12500,
  dueDate: '2026-12-10',
  status: 'sent',
  documentStatus: 'issued',
} as const

describe('invoice collection reminder', () => {
  it('uses the remaining balance, not the gross amount, in every tone', () => {
    const facts = invoiceReminderFacts(invoice)
    expect(facts).not.toBeNull()
    if (!facts) return
    for (const tone of ['cordial', 'formal', 'directo'] as const) {
      const result = invoiceReminderMessage(facts, tone)
      expect(result).toContain(invoice.number)
      expect(result).toMatch(/200,00\s€/)
      expect(result).not.toContain('325')
      expect(result).toContain('10 de diciembre de 2026')
    }
  })

  it('omits a missing or invalid due date instead of adding a new deadline', () => {
    for (const dueDate of ['', '2026-02-30']) {
      const facts = invoiceReminderFacts({ ...invoice, dueDate })
      expect(facts?.dueDate).toBeNull()
      if (facts) expect(invoiceReminderMessage(facts)).not.toContain('vencimiento')
    }
  })

  it('does not offer reminders for paid, zero-balance, or non-issued invoices', () => {
    expect(invoiceReminderFacts({ ...invoice, status: 'paid' })).toBeNull()
    expect(invoiceReminderFacts({ ...invoice, paidCents: invoice.totalCents })).toBeNull()
    // A historical or future non-issued record should not expose a payment reminder.
    expect(invoiceReminderFacts({ ...invoice, documentStatus: 'cancelled' as 'issued' })).toBeNull()
  })
})
