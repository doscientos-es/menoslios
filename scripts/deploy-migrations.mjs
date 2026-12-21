import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const projectRef = 'vqyicgarlksirpzrngut'
const cliVersion = '3.1.0'

export function migrationTarget(value) {
  if (!value) throw new Error('SUPABASE_MIGRATION_DB_URL is required for this deployment')

  let url
  try {
    url = new URL(value)
  } catch {
    throw new Error('SUPABASE_MIGRATION_DB_URL is not a valid PostgreSQL connection URL')
  }

  const direct = url.hostname === `db.${projectRef}.supabase.co` && url.username === 'postgres'
  const sessionPooler =
    url.hostname.endsWith('.pooler.supabase.com') && url.username === `postgres.${projectRef}`

  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    (!direct && !sessionPooler) ||
    (url.port && url.port !== '5432') ||
    url.pathname !== '/postgres' ||
    !url.password
  ) {
    throw new Error(
      'Use the PostgreSQL direct or Session pooler URL for Supabase project ' + projectRef,
    )
  }

  if (url.hash || [...url.searchParams.keys()].some((key) => key !== 'sslmode')) {
    throw new Error('Unsupported PostgreSQL connection options for deployment migrations')
  }

  const sslMode = url.searchParams.get('sslmode')
  if (sslMode && !['require', 'verify-ca', 'verify-full'].includes(sslMode)) {
    throw new Error('Supabase migrations require an encrypted PostgreSQL connection')
  }
  url.searchParams.set('sslmode', sslMode ?? 'require')
  return url
}

export function runMigrations(env, run = spawnSync) {
  const url = migrationTarget(env.SUPABASE_MIGRATION_DB_URL)
  const target = url.toString()
  const { SUPABASE_MIGRATION_DB_URL: _migrationUrl, ...cliEnv } = env
  const result = run(
    'npx',
    [
      '--yes',
      'supabase@' + cliVersion,
      'db',
      'push',
      '--remote=' + target,
      '--yes',
      '--skip-vault',
    ],
    { env: cliEnv, encoding: 'utf8' },
  )
  if (result.status !== 0) {
    let details = [result.stdout, result.stderr].filter(Boolean).join('\n')
    for (const secret of [
      target,
      env.SUPABASE_MIGRATION_DB_URL,
      url.password,
      decodeURIComponent(url.password),
    ]) {
      if (secret) details = details.replaceAll(secret, '[redacted]')
    }
    const message = 'Supabase migrations failed. The deployment has been stopped.'
    throw new Error(details ? message + '\n' + details.trimEnd().slice(-4000) : message)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    runMigrations(process.env)
  } catch (error) {
    process.exitCode = 1
  }
}
