import type { RedsysConfig } from './redsys.ts'

/** Public Redsys sandbox fixture, never used for real payments or saved card references. */
const publicSandbox: RedsysConfig = {
  environment: 'test',
  currency: '978',
  merchantCode: '999008881',
  terminal: '01',
  secretKey: 'sq7HjrUOBfKmC576ILgskD5srU870gJ7',
}

export function onboardingSandboxEnabled(): boolean {
  return (
    Deno.env.get('MENOSLIOS_ONBOARDING_PAYMENTS_LIVE') !== 'true' &&
    Deno.env.get('MENOSLIOS_ONBOARDING_SANDBOX') !== 'false'
  )
}

export function readOnboardingSandboxConfig(): RedsysConfig | null {
  if (!onboardingSandboxEnabled()) return null
  const merchantCode = Deno.env.get('REDSYS_SANDBOX_MERCHANT_CODE')?.trim()
  const terminal = Deno.env.get('REDSYS_SANDBOX_TERMINAL')?.trim()
  const secretKey = Deno.env.get('REDSYS_SANDBOX_SECRET_KEY')?.trim()
  if (!merchantCode && !terminal && !secretKey) return publicSandbox
  if (
    !merchantCode ||
    !/^\d{9}$/.test(merchantCode) ||
    !terminal ||
    !/^\d{1,3}$/.test(terminal) ||
    !secretKey
  )
    return null
  return { environment: 'test', currency: '978', merchantCode, terminal, secretKey }
}
