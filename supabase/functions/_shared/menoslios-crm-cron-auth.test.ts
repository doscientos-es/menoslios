import { describe, expect, it } from 'vitest'

import { isMenosliosCrmCronAuthorized } from './menoslios-crm-cron-auth.ts'

const key = 'MENOSLIOS_CRM_CRON_SECRET'
const dedicated = 'ab'.repeat(32)
const legacy = 'cd'.repeat(32)

function requestWith(secret?: string) {
  return new Request('https://example.test/cron', {
    method: 'POST',
    headers: secret ? { 'x-cron-secret': secret } : {},
  })
}

describe('Menos Líos CRM cron authorization', () => {
  it('accepts only the dedicated header, not the shared scheduler credential', () => {
    const env: Record<string, string> = { [key]: dedicated, CRON_SECRET: legacy }
    expect(isMenosliosCrmCronAuthorized(requestWith(dedicated), (name) => env[name])).toBe(true)
    expect(isMenosliosCrmCronAuthorized(requestWith(legacy), (name) => env[name])).toBe(false)
    expect(isMenosliosCrmCronAuthorized(requestWith(), (name) => env[name])).toBe(false)
  })

  it('fails closed without dedicated configuration, or when it is malformed', () => {
    expect(
      isMenosliosCrmCronAuthorized(requestWith(legacy), (name) =>
        name === 'CRON_SECRET' ? legacy : undefined,
      ),
    ).toBe(false)
    for (const invalid of [
      '',
      'short',
      'z'.repeat(64),
      dedicated + '\n',
      dedicated.toUpperCase(),
    ]) {
      expect(isMenosliosCrmCronAuthorized(requestWith(dedicated), () => invalid)).toBe(false)
    }
  })
})
