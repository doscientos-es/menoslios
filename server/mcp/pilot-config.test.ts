import { describe, expect, it } from 'vitest'

import { isChatGptCallback, validConsentHandle } from '../../src/shared/domain/mcp-consent'
import { readPilotConfig, remainingTokenSeconds, requestedReadScopes } from './pilot-config'

const env = {
  MCP_ENABLED: 'true',
  MCP_ALLOWED_COMPANY_IDS: '10000000-0000-4000-8000-000000000001',
  MCP_SUPABASE_URL: 'https://testing.supabase.co',
  MCP_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_testing',
}

describe('private pilot configuration', () => {
  it('is off by default and rejects URLs or keys outside the narrow Supabase profile', () => {
    expect(readPilotConfig({})).toBeNull()
    expect(readPilotConfig({ ...env, MCP_ALLOWED_COMPANY_IDS: '' })).toBeNull()
    expect(
      readPilotConfig({ ...env, MCP_SUPABASE_URL: 'https://testing.supabase.co.evil.example' }),
    ).toBeNull()
    expect(
      readPilotConfig({ ...env, MCP_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_testing' }),
    ).toBeNull()
    expect(readPilotConfig(env)?.companyIds.size).toBe(1)
  })

  it('never grants write scopes or outlives upstream authentication', () => {
    expect(requestedReadScopes([])).toEqual(['clients:read', 'agenda:read'])
    expect(requestedReadScopes(['clients:read'])).toEqual(['clients:read'])
    expect(requestedReadScopes(['estimates:draft'])).toBeNull()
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
