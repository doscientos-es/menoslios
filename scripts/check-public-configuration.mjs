import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadEnv } from 'vite'

const privateName =
  /(?:^|_)(?:SECRET(?:S)?|TOKEN|PASSWORD|PRIVATE_KEY|SERVICE_ROLE|API_KEY)(?:_|$)/i
const opaqueSecret = /\bsb_secret_[\w-]+/

export function parseWranglerJsonc(source) {
  // Match complete strings first; URL slashes, commas and escapes must stay intact.
  const tokens = /"(?:\\[\s\S]|[^"\\])*"|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g
  const withoutComments = source.replace(tokens, (part) => (part.startsWith('/') ? '' : part))
  return JSON.parse(
    withoutComments.replace(/"(?:\\[\s\S]|[^"\\])*"|,(?=\s*[}\]])/g, (part) =>
      part === ',' ? '' : part,
    ),
  )
}

function isServiceJwt(value) {
  const parts = value.trim().split('.')
  if (parts.length !== 3 || !parts.every((part) => /^[\w-]+$/.test(part))) return false
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))?.role === 'service_role'
  } catch {
    return false
  }
}

function hasPrivateValue(value) {
  if (typeof value === 'string') return opaqueSecret.test(value) || isServiceJwt(value)
  if (value && typeof value === 'object') return Object.values(value).some(hasPrivateValue)
  return false
}

function inspectValues(values, scope) {
  if (!values || typeof values !== 'object') return []
  return Object.entries(values).flatMap(([name, value]) => {
    if (!privateName.test(name) && !hasPrivateValue(value)) return []
    const label = /^[A-Z][A-Z0-9_]{0,79}$/.test(name) ? name : 'nombre no mostrado'
    return [`${scope}: ${label}. Usa un Secret de ejecución, no una variable pública.`]
  })
}

export function publicConfigurationProblems(config, viteEnv) {
  const environments = Object.values(config.env ?? {})
  return [
    ...inspectValues(config.vars, 'Wrangler vars'),
    ...environments.flatMap((entry) => inspectValues(entry?.vars, 'Wrangler env vars')),
    ...inspectValues(
      Object.fromEntries(Object.entries(viteEnv).filter(([name]) => name.startsWith('VITE_'))),
      'Vite',
    ),
  ]
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url))
  try {
    const config = parseWranglerJsonc(readFileSync(resolve(root, 'wrangler.jsonc'), 'utf8'))
    const errors = publicConfigurationProblems(config, loadEnv('production', root, 'VITE_'))
    if (errors.length) {
      for (const error of errors) process.stderr.write(`${error}\n`)
      process.exitCode = 1
    }
  } catch {
    // Parser and filesystem errors can contain configuration values; don't print their details.
    process.stderr.write('No se pudo verificar la configuración pública de Wrangler y Vite.\n')
    process.exitCode = 1
  }
}
