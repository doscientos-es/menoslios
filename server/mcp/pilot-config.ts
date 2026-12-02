import { z } from 'zod'

import { mcpOrigin } from '../../src/shared/domain/mcp-consent'
export const appOrigin = 'https://app.menoslios.com'
export const mcpResource = `${mcpOrigin}/mcp`
export const mcpMetadataPath = '/.well-known/oauth-protected-resource/mcp'
export const maxPilotTokenSeconds = 15 * 60
export const pilotScopes = ['clients:read', 'agenda:read'] as const
const uuid = z.string().uuid()
export const pilotGrantSchema = z.object({
  userId: uuid,
  companyId: uuid,
  upstreamAccessToken: z.string().min(20).max(9000),
  upstreamExpiresAt: z.number().int().positive(),
  scopes: z.array(z.enum(pilotScopes)).min(1).max(2),
})
export type PilotGrant = z.infer<typeof pilotGrantSchema>

export type PilotEnv = {
  MCP_ENABLED?: string
  MCP_ALLOWED_COMPANY_IDS?: string
  MCP_SUPABASE_URL?: string
  MCP_SUPABASE_PUBLISHABLE_KEY?: string
}

export function readPilotConfig(env: PilotEnv) {
  if (env.MCP_ENABLED !== 'true') return null
  const ids = (env.MCP_ALLOWED_COMPANY_IDS ?? '').split(',').map((id) => id.trim())
  if (!ids.length || ids.some((id) => !uuid.safeParse(id).success)) return null

  try {
    const url = new URL(env.MCP_SUPABASE_URL ?? '')
    const key = env.MCP_SUPABASE_PUBLISHABLE_KEY ?? ''
    if (
      url.protocol !== 'https:' ||
      !/^[a-z0-9]+\.supabase\.co$/.test(url.hostname) ||
      url.href !== `https://${url.hostname}/` ||
      !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)
    ) {
      return null
    }
    return { companyIds: new Set(ids), supabaseUrl: url.origin, publishableKey: key }
  } catch {
    return null
  }
}

export type PilotConfig = NonNullable<ReturnType<typeof readPilotConfig>>

export function remainingTokenSeconds(expiresAt: number, now = Date.now() / 1000) {
  return Math.min(maxPilotTokenSeconds, Math.floor(expiresAt - now) - 5)
}

export function requestedReadScopes(value: readonly string[]) {
  // A client that omits an initial scope requests the two scopes shown on the consent page.
  if (!value.length) return [...pilotScopes]
  const valid = z.array(z.enum(pilotScopes)).max(2).safeParse(value)
  return valid.success ? [...new Set(valid.data)] : null
}
