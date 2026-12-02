import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

import { strToU8, zipSync } from 'fflate'

const source = new URL('../plugins/chatgpt/menos-lios/', import.meta.url)
const icon = new URL('../public/iso.png', import.meta.url)
const outputFolder = new URL('../dist-plugins/', import.meta.url)
const openAi = 'com.openai'
const restrictedHosts = /(^|\.)(localhost|example\.(com|org|net)|invalid|test|local)$/i

function publicHttpsUrl(value, label) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw new Error(`${label}: indica una URL HTTPS pública.`)
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.hash ||
    url.search ||
    restrictedHosts.test(url.hostname) ||
    !/[a-z]\.[a-z]/i.test(url.hostname)
  ) {
    throw new Error(`${label}: usa una URL HTTPS pública sin parámetros ni credenciales.`)
  }
  return url
}

function policyUrl(value, label) {
  const url = publicHttpsUrl(value, label)
  if (
    !['menoslios.com', 'www.menoslios.com', 'app.menoslios.com'].includes(url.hostname) ||
    ['/', '/privacidad', '/aviso-legal'].includes(url.pathname.replace(/\/$/, '') || '/')
  ) {
    throw new Error(`${label}: apunta a la página específica del conector de Menos Líos.`)
  }
  return url.href
}

async function sourceJson(filename) {
  return JSON.parse(await readFile(new URL(filename, source), 'utf8'))
}

export async function makePluginPackage({
  review = false,
  privacyUrl,
  termsUrl,
  recordingUrl,
} = {}) {
  const [manifest, mcp, testCases, logo] = await Promise.all([
    sourceJson('plugin.json'),
    sourceJson('mcp.json'),
    sourceJson('review-cases.json'),
    readFile(icon),
  ])

  const listing = manifest.extensions[openAi].interface
  if (testCases.positive.length !== 5 || testCases.negative.length !== 3) {
    throw new Error('La revisión requiere exactamente 5 casos positivos y 3 negativos.')
  }

  manifest.extensions[openAi].review.test_cases = testCases

  if (review) {
    listing.privacyPolicyURL = policyUrl(
      privacyUrl ?? listing.privacyPolicyURL,
      'Política de privacidad',
    )
    listing.termsOfServiceURL = policyUrl(
      termsUrl ?? listing.termsOfServiceURL,
      'Condiciones del conector',
    )
    if (listing.privacyPolicyURL === listing.termsOfServiceURL) {
      throw new Error('Privacidad y condiciones necesitan enlaces distintos.')
    }
    manifest.extensions[openAi].review.demo_recording_url = publicHttpsUrl(
      recordingUrl,
      'Vídeo de revisión',
    ).href
  } else if (privacyUrl || termsUrl || recordingUrl) {
    throw new Error('Usa --review si quieres incluir enlaces definitivos.')
  }

  const encode = (json) => strToU8(JSON.stringify(json, null, 2) + '\n')
  // An explicit allowlist keeps local files, fixture credentials and project sources out of the ZIP.
  const archive = zipSync(
    {
      'plugin.json': encode(manifest),
      'mcp.json': encode(mcp),
      'assets/icon.png': logo,
    },
    { mtime: new Date(2026, 0, 1) },
  )

  return {
    archive,
    filename: `menos-lios-${manifest.version}-${review ? 'review' : 'draft'}.zip`,
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      review: { type: 'boolean' },
      'privacy-url': { type: 'string' },
      'terms-url': { type: 'string' },
      'recording-url': { type: 'string' },
    },
  })
  const { archive, filename } = await makePluginPackage({
    review: values.review,
    privacyUrl: values['privacy-url'],
    termsUrl: values['terms-url'],
    recordingUrl: values['recording-url'],
  })
  const output = fileURLToPath(new URL(filename, outputFolder))
  await mkdir(dirname(output), { recursive: true })
  await writeFile(output, archive)
  process.stdout.write(output + '\n')
  if (!values.review) {
    process.stdout.write('Borrador para probar la subida. Aún no enviar a revisión.\n')
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    process.stderr.write(
      (error instanceof Error ? error.message : 'Error al generar el plugin') + '\n',
    )
    process.exitCode = 1
  })
}
