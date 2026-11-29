import { describe, expect, it } from 'vitest'

import { parseWranglerJsonc, publicConfigurationProblems } from './check-public-configuration.mjs'

describe('configuración pública', () => {
  it('admite JSONC y URL sin transformar su contenido', () => {
    const config = parseWranglerJsonc(`{
      // Comentario
      "vars": { "SUPABASE_URL": "https://example.test/a,b", /* comentario */ },
    }`)
    expect(config.vars.SUPABASE_URL).toBe('https://example.test/a,b')
    expect(
      publicConfigurationProblems(config, {
        VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
        SUPABASE_SERVICE_ROLE_KEY: 'private value outside build exposure',
      }),
    ).toEqual([])
  })

  it('rechaza nombres privados en Wrangler, entornos y Vite sin exponer sus valores', () => {
    const errors = publicConfigurationProblems(
      {
        vars: { SUPABASE_SERVICE_ROLE_KEY: 'runtime-fixture' },
        env: { preview: { vars: { REDSYS_SIGNING_SECRET: 'preview-fixture' } } },
      },
      { VITE_SUPABASE_SECRET_KEYS: 'vite-fixture' },
    )
    expect(errors).toHaveLength(3)
    expect(errors.join(' ')).toContain('Wrangler env vars: REDSYS_SIGNING_SECRET')
    expect(errors.join(' ')).not.toContain('fixture')
  })

  it('rechaza claves de servidor inscritas por error bajo un nombre público', () => {
    const role = Buffer.from('{"role":"service_role"}').toString('base64url')
    const errors = publicConfigurationProblems(
      { vars: { VITE_PUBLIC_CONFIGURATION: { setting: 'sb_secret_synthetic_value' } } },
      { VITE_SUPABASE_PUBLISHABLE_KEY: `header.${role}.signature` },
    )
    expect(errors).toHaveLength(2)
    expect(errors.join(' ')).not.toContain('synthetic')
    expect(errors.join(' ')).not.toContain('signature')
  })
})
