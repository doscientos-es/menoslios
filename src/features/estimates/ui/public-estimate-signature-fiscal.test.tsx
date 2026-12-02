import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'

import {
  fiscalDataForSigning,
  PublicEstimateFiscalFields,
} from './public-estimate-signature-fiscal'

it('shows only missing fiscal fields and omits the form when all are complete', () => {
  const values = { taxId: 'do-not-display', address: 'Dirección pendiente' }
  const onChange = () => undefined
  const markup = renderToStaticMarkup(
    <PublicEstimateFiscalFields
      requirements={['postalCode', 'city']}
      values={values}
      disabled={false}
      onChange={onChange}
    />,
  )
  expect(markup).toContain('Código postal')
  expect(markup).toContain('Localidad')
  expect(markup).not.toContain('NIF')
  expect(markup).not.toContain('Dirección fiscal')
  expect(markup).not.toContain('do-not-display')
  expect(
    renderToStaticMarkup(
      <PublicEstimateFiscalFields
        requirements={[]}
        values={values}
        disabled={false}
        onChange={onChange}
      />,
    ),
  ).toBe('')
})

it('allows signing only with complete valid input and submits just the requested fields', () => {
  expect(fiscalDataForSigning([], { city: 'Mataró' })).toBeUndefined()
  expect(
    fiscalDataForSigning(['postalCode', 'city'], { postalCode: '08301', city: ' ' }),
  ).toBeNull()
  expect(fiscalDataForSigning(['postalCode'], { postalCode: 'x'.repeat(33) })).toBeNull()
  expect(
    fiscalDataForSigning(['postalCode', 'city'], {
      postalCode: ' 08301 ',
      city: ' Mataró ',
      name: 'No modificar',
    }),
  ).toEqual({ postalCode: '08301', city: 'Mataró' })
})
