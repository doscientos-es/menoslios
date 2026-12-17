import { describe, expect, it } from 'vitest'

import { parseProformaDraft } from './proforma'

const today = '2026-12-14'
const draft = {
  clientId: '11111111-1111-4111-8111-111111111111',
  concept: ' Señal de instalación ',
  amount: '363,00',
  vat: '21',
  validUntil: today,
  instructions: '',
  customerReference: '',
}

describe('proforma draft', () => {
  it('parses Spanish amounts as exact cents and trims the concept', () => {
    expect(parseProformaDraft(draft, today)).toMatchObject({
      success: true,
      data: { concept: 'Señal de instalación', amount: 36300, vat: 21, validUntil: today },
    })
  })

  it.each([{ amount: '3,631' }, { amount: '0' }, { vat: '101' }, { validUntil: '2026-12-13' }])(
    'rejects %o as an invalid document value',
    (invalid) => expect(parseProformaDraft({ ...draft, ...invalid }, today).success).toBe(false),
  )
})
