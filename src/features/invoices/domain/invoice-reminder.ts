import { formatEuros } from '@/shared/domain/money'
import type { Invoice } from '@/shared/domain/types'

import { invoiceOutstandingCents } from './invoice-collection'

type ReminderInvoice = Pick<
  Invoice,
  'number' | 'status' | 'documentStatus' | 'totalCents' | 'paidCents' | 'dueDate'
>
type ReminderTone = 'cordial' | 'formal' | 'directo'

const dateFormat = new Intl.DateTimeFormat('es-ES', {
  dateStyle: 'long',
  timeZone: 'UTC',
})

function formatDueDate(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(value + 'T00:00:00Z')
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null
  return dateFormat.format(date)
}

export function invoiceReminderFacts(invoice: ReminderInvoice) {
  const number = invoice.number.trim()
  const outstandingCents = invoiceOutstandingCents(invoice)
  if (
    !number ||
    invoice.documentStatus !== 'issued' ||
    (invoice.status !== 'issued' && invoice.status !== 'sent') ||
    !Number.isSafeInteger(outstandingCents) ||
    outstandingCents <= 0
  )
    return null
  return {
    number,
    amount: formatEuros(outstandingCents),
    dueDate: formatDueDate(invoice.dueDate),
  }
}

export type InvoiceReminderFacts = NonNullable<ReturnType<typeof invoiceReminderFacts>>

export function invoiceReminderMessage(
  facts: InvoiceReminderFacts,
  tone: ReminderTone = 'cordial',
) {
  const { number, amount, dueDate } = facts
  const due = dueDate ? ' El vencimiento indicado en la factura es el ' + dueDate + '.' : ''
  if (tone === 'formal')
    return (
      'Buenos días,\n\nLe escribimos en relación con la factura ' +
      number +
      ', con un saldo pendiente de ' +
      amount +
      '.' +
      due +
      '\n\nSi necesita una copia de la factura, podemos reenviársela. Gracias.'
    )
  if (tone === 'directo')
    return (
      'Hola,\n\nQuedan ' +
      amount +
      ' pendientes de la factura ' +
      number +
      '.' +
      due +
      '\n\n¿Puedes confirmarme la previsión de pago? Gracias.'
    )
  return (
    'Hola,\n\nTe escribo para recordarte que quedan ' +
    amount +
    ' pendientes de la factura ' +
    number +
    '.' +
    due +
    '\n\nSi necesitas que te reenvíe la factura, dímelo. Gracias.'
  )
}
