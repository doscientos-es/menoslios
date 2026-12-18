import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

import { LedgerEntryDates } from './ledger-entry-dates'

const date = '2026-12-11'
const onDateChange = vi.fn()
const payment = { value: '2099-12-13', onChange: vi.fn(), invalid: false }

it('exposes an optional payment date separate from the invoice date', () => {
  const html = renderToStaticMarkup(
    <LedgerEntryDates date={date} payment={payment} onDateChange={onDateChange} />,
  )
  expect(html).toContain('Fecha de la factura')
  expect(html).not.toContain(' max=')
  expect(html).toContain('Fecha de pago')
  expect(html).toContain('name="paidOn"')
  expect(html).toContain('value="2099-12-13"')
  expect(html).toContain('value="2026-12-11"')
  expect(html).toContain('Quitar fecha de pago')
})

it('keeps the original invoice date field for income and gives payment errors an accessible message', () => {
  const income = renderToStaticMarkup(<LedgerEntryDates date={date} onDateChange={onDateChange} />)
  expect(income).not.toContain('name="paidOn"')
  const invalid = renderToStaticMarkup(
    <LedgerEntryDates
      date={date}
      payment={{ ...payment, invalid: true }}
      onDateChange={onDateChange}
    />,
  )
  expect(invalid).toContain('aria-invalid="true"')
  expect(invalid).toContain('role="alert"')
})
