import { expect, it } from 'vitest'

import { AppAssetLoadError, AppCheckError, describePageFailure } from './app-error-feedback'

it('adapts feedback to the failed check and does not mislabel an outage as an access error', () => {
  expect(describePageFailure(new AppCheckError('onboarding', 404), false).title).toMatch(/alta/)
  expect(describePageFailure(new AppCheckError('subscription', 503), false).title).toMatch(
    /acceso de tu empresa/,
  )
  expect(describePageFailure(new AppCheckError('configuration'), false).description).toMatch(
    /soporte/,
  )
  expect(describePageFailure(new AppCheckError('session'), true).title).toBe('Sin conexión')
})

it('provides a safe next step without echoing arbitrary thrown messages', () => {
  expect(describePageFailure(new AppCheckError('subscription', 401), false).description).toMatch(
    /cierra sesión/,
  )
  expect(describePageFailure(new AppCheckError('subscription', 403), false).description).toMatch(
    /administra/,
  )
  expect(describePageFailure(new AppCheckError('onboarding', 429), false).description).toMatch(
    /Espera/,
  )
  expect(JSON.stringify(describePageFailure(new Error('internal credential'), false))).not.toMatch(
    /internal credential/,
  )
})

it('offers a full reload for a missing build chunk but not while offline', () => {
  const error = new TypeError(
    'Failed to fetch dynamically imported module: https://app.test/assets/missing.js',
  )
  expect(describePageFailure(error, false)).toMatchObject({ reload: true })
  expect(describePageFailure(error, true)).not.toHaveProperty('reload')
  expect(describePageFailure(new AppAssetLoadError(error), false)).toMatchObject({ reload: true })
  expect(describePageFailure(new Error('Module evaluation failed'), false)).not.toHaveProperty(
    'reload',
  )
})
