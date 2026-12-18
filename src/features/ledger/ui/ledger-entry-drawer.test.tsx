import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'

import type { LedgerEntry } from '@/shared/domain/types'

import { EntryDetails, EntryTrigger } from './ledger-entry-drawer'

const expense: LedgerEntry = {
  id: 'one',
  tenantId: 'tenant',
  kind: 'expense',
  date: '2026-11-04',
  paidOn: '2099-12-10',
  concept: 'Material eléctrico',
  category: 'Compras',
  counterpartyName: 'Proveedor Norte',
  documentNumber: 'F-25',
  counterpartyTaxId: 'TEST-123',
  amountCents: 12100,
  vatRate: 21,
  estimateId: null,
  milestoneId: null,
}
it('exposes an accessible action and separates the invoice and payment dates', () => {
  const trigger = renderToStaticMarkup(<EntryTrigger entry={expense} onOpen={() => undefined} />)
  expect(trigger).toContain('aria-haspopup="dialog"')
  expect(trigger).toContain('Ver detalle de Material eléctrico')
  const body = renderToStaticMarkup(<EntryDetails entry={expense} project="Obra centro" />)
  for (const label of [
    'Proveedor Norte',
    'TEST-123',
    'F-25',
    'Obra centro',
    '4 de noviembre de 2026',
    'Pago previsto',
    '10 de diciembre de 2099',
    '100,00',
    '21,00',
    '121,00',
  ])
    expect(body).toContain(label)
})
it('uses the payment linked from the calendar and leaves missing dates explicit', () => {
  const entry = { ...expense, paidOn: null }
  expect(renderToStaticMarkup(<EntryDetails entry={entry} />)).toContain('Sin fecha registrada')
  expect(renderToStaticMarkup(<EntryDetails entry={entry} paidOn="2026-12-03" />)).toContain(
    '3 de diciembre de 2026',
  )
})
