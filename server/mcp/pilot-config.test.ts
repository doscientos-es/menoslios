import { describe, expect, it } from 'vitest'

import { isChatGptCallback, validConsentHandle } from '../../src/shared/domain/mcp-consent'
import { readPilotConfig, remainingTokenSeconds, requestedReadScopes } from './pilot-config'

const env = {
  MCP_ENABLED: 'true',
  MCP_SUPABASE_URL: 'https://testing.supabase.co',
  MCP_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_testing',
}

describe('private pilot configuration', () => {
  it('is off by default and rejects URLs or keys outside the narrow Supabase profile', () => {
    expect(readPilotConfig({})).toBeNull()
    expect(readPilotConfig({ ...env, MCP_ENABLED: 'false' })).toBeNull()
    expect(
      readPilotConfig({ ...env, MCP_SUPABASE_URL: 'https://testing.supabase.co.evil.example' }),
    ).toBeNull()
    expect(
      readPilotConfig({ ...env, MCP_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_testing' }),
    ).toBeNull()
    expect(readPilotConfig(env)?.supabaseUrl).toBe(env.MCP_SUPABASE_URL)
  })

  it('does not grant sending or outlive upstream authentication', () => {
    expect(requestedReadScopes([])).toEqual([
      'clients:read',
      'clients:write',
      'agenda:read',
      'office:read',
      'projects:read',
      'profitability:read',
      'estimates:draft',
      'estimates:write',
      'work:draft',
      'visits:report_draft',
      'billing:read',
      'visits:day',
      'visits:write',
    ])
    expect(requestedReadScopes(['clients:read'])).toEqual(['clients:read'])
    expect(requestedReadScopes(['estimates:draft'])).toEqual(['estimates:draft'])
    expect(requestedReadScopes(['work:draft'])).toEqual(['work:draft'])
    expect(requestedReadScopes(['work:schedule'])).toBeNull()
    expect(requestedReadScopes(['visits:report_draft'])).toEqual(['visits:report_draft'])
    expect(requestedReadScopes(['estimates:send'])).toBeNull()
    expect(remainingTokenSeconds(2000, 1000)).toEqual(900)
    expect(remainingTokenSeconds(1200, 1000)).toEqual(195)
  })

  it('allows only the exact stable ChatGPT callback and syntactic consent handles', () => {
    expect(
      isChatGptCallback('https://chatgpt.com/connector_platform_oauth_redirect?code=fake'),
    ).toBe(true)
    expect(
      isChatGptCallback('https://chatgpt.com.evil.example/connector_platform_oauth_redirect'),
    ).toBe(false)
    expect(isChatGptCallback('https://chatgpt.com/connector/oauth/unknown-callback')).toBe(false)
    expect(validConsentHandle('A1_-'.repeat(10))).toBe(true)
    expect(validConsentHandle('https://elsewhere.test')).toBe(false)
  })
})
