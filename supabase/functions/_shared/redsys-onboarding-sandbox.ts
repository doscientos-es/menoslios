import { readRedsysConfig, type RedsysConfig } from './redsys.ts'

/** Public Redsys sandbox fixture, never used for real payments or saved card references. */
const publicSandbox: RedsysConfig = {
  environment: 'test',
  currency: '978',
  merchantCode: '999008881',
  terminal: '01',
  secretKey: 'sq7HjrUOBfKmC576ILgskD5srU870gJ7',
}

export function onboardingSandboxEnabled(): boolean {
  const environment = Deno.env.get('REDSYS_ENVIRONMENT')?.trim()
  return (
    Deno.env.get('MENOSLIOS_ONBOARDING_PAYMENTS_LIVE') !== 'true' &&
    Deno.env.get('MENOSLIOS_ONBOARDING_SANDBOX') !== 'false' &&
    (!environment || environment === 'test')
  )
}

export function readOnboardingSandboxConfig(): RedsysConfig | null {
  if (!onboardingSandboxEnabled()) return null
  const hasCustomMerchant = ['MERCHANT_CODE', 'TERMINAL', 'SECRET_KEY'].some((name) =>
    Deno.env.get(`REDSYS_${name}`)?.trim(),
  )
  if (!hasCustomMerchant) return publicSandbox
  const config = readRedsysConfig()
  return config?.environment === 'test' && config.currency === '978' ? config : null
}
