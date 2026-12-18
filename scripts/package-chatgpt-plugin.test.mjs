import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import { makePluginPackage } from './package-chatgpt-plugin.mjs'

const review = {
  review: true,
  privacyUrl: 'https://www.menoslios.com/privacidad-chatgpt-fixture',
  termsUrl: 'https://www.menoslios.com/condiciones-chatgpt-fixture',
  recordingUrl: 'https://www.menoslios.com/video-chatgpt-fixture',
}
const parse = (archive, name) => JSON.parse(strFromU8(unzipSync(archive)[name]))

describe('package for the ChatGPT directory', () => {
  it('creates a deterministic draft ZIP with only its public assets and CIMD endpoint', async () => {
    const { archive, filename } = await makePluginPackage()
    expect(filename).toMatch(/^menos-lios-\d+\.\d+\.\d+-draft\.zip$/)
    expect(Object.keys(unzipSync(archive)).sort()).toEqual([
      'assets/icon.png',
      'mcp.json',
      'plugin.json',
    ])
    expect(archive).toEqual((await makePluginPackage()).archive)
    const openAi = parse(archive, 'plugin.json').extensions['com.openai']
    expect(openAi.interface.logo).toBe('./assets/icon.png')
    expect(openAi.review.test_cases.positive).toHaveLength(5)
    expect(openAi.review.test_cases.negative).toHaveLength(3)
    expect(openAi.review.demo_recording_url).toBeUndefined()
    const server = parse(archive, 'mcp.json').mcpServers['menos-lios']
    expect(server).toMatchObject({
      type: 'streamable-http',
      url: 'https://mcp.menoslios.com/mcp',
      extensions: {
        'com.openai': {
          auth: {
            type: 'oauth',
            client: { mode: 'cimd' },
            defaultScopes: [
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
              'offline_access',
            ],
          },
        },
      },
    })
    expect(strFromU8(unzipSync(archive)['mcp.json'])).not.toMatch(/headers|clientSecret|clientId/)
  })

  it('adds review materials only when explicit connector-specific public URLs are provided', async () => {
    const { archive, filename } = await makePluginPackage(review)
    expect(filename).toMatch(/^menos-lios-\d+\.\d+\.\d+-review\.zip$/)
    const openAi = parse(archive, 'plugin.json').extensions['com.openai']
    expect(openAi.interface.privacyPolicyURL).toBe(review.privacyUrl)
    expect(openAi.interface.termsOfServiceURL).toBe(review.termsUrl)
    expect(openAi.review.demo_recording_url).toBe(review.recordingUrl)
    expect(openAi.review.commerce).toBe(false)
    expect(openAi.review.prompts).toHaveLength(3)
    expect(openAi.publication.translations['es-ES'].subtitle).toBe('Tu oficina en ChatGPT')
    expect(openAi.review.test_cases.positive).toHaveLength(5)
    expect(openAi.review.test_cases.negative).toHaveLength(3)
  })

  it('refuses incomplete review and refuses links that could expose credentials', async () => {
    await expect(makePluginPackage({ review: true })).rejects.toThrow('Vídeo de revisión')
    await expect(
      makePluginPackage({ ...review, privacyUrl: 'https://www.menoslios.com/privacidad' }),
    ).rejects.toThrow('página específica del conector')
    await expect(
      makePluginPackage({ ...review, termsUrl: 'https://www.menoslios.com/aviso-legal' }),
    ).rejects.toThrow('página específica del conector')
    await expect(
      makePluginPackage({
        ...review,
        recordingUrl: 'https://www.menoslios.com/video?secret=fixture',
      }),
    ).rejects.toThrow('sin parámetros ni credenciales')
    await expect(
      makePluginPackage({ ...review, recordingUrl: 'https://example.com/fake-video' }),
    ).rejects.toThrow('URL HTTPS pública')
    await expect(makePluginPackage({ privacyUrl: review.privacyUrl })).rejects.toThrow('--review')
  })
})
