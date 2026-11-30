import { estimateEmailTotal } from './estimate-email-total.ts'

type JsonObject = Record<string, unknown>
export type ConfirmedEmailAction = { mode: 'preview' } | { mode: 'confirm'; token: string }
const tokenPattern = /^(\d{13})\.([\da-f-]{36})\.([\da-f]{64})$/
const reviewDurationMs = 10 * 60_000
const encoder = new TextEncoder()

const defaultEstimateEmailAppOrigin = 'https://app.menoslios.com'

/** Resolve this flow's trusted deployment origin; never infer it from the request or legacy settings. */
export function estimateEmailAppOrigin(configured: string | undefined): string | null {
  const candidate = configured?.trim() || defaultEstimateEmailAppOrigin
  if (candidate.length > 2048 || !/^https:\/\/[^/?#\\\s]+\/?$/i.test(candidate)) return null
  try {
    const url = new URL(candidate)
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/')
      return null
    return url.origin
  } catch {
    return null
  }
}

export function readConfirmedEmailAction(input: unknown): ConfirmedEmailAction | null {
  if (!input || typeof input !== 'object' || !('mode' in input)) return null
  if (input.mode === 'preview' && Object.keys(input).length === 1) return { mode: 'preview' }
  if (
    input.mode === 'confirm' &&
    Object.keys(input).length === 2 &&
    'token' in input &&
    typeof input.token === 'string' &&
    tokenPattern.test(input.token)
  )
    return { mode: 'confirm', token: input.token }
  return null
}

function object(value: unknown): JsonObject {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonObject) : {}
}

const string = (value: unknown) => (typeof value === 'string' ? value : '')
const emailPattern = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/

export type PreparedEstimateEmail = NonNullable<ReturnType<typeof prepareEstimateEmail>>

export function prepareEstimateEmail({
  snapshot,
  to,
  tenant,
  link,
  draft,
  updatedAt,
}: {
  snapshot: JsonObject
  to: string
  tenant: JsonObject
  link: string
  draft: boolean
  updatedAt: string
}) {
  const estimate = object(snapshot.estimate)
  const issuer = object(snapshot.tenant)
  const client = object(snapshot.client)
  const number = string(estimate.number).trim()
  const title = string(estimate.title).trim()
  const company = string(issuer.name).trim()
  const totalCents = estimateEmailTotal(snapshot)
  if (!number || !title || !company || totalCents === null || !emailPattern.test(to)) return null

  const signature = string(tenant.email_signature).trim() || company
  const intro = string(tenant.estimate_email_intro).trim()
  const fromName = string(tenant.email_from_name).trim() || company
  const tenantEmail = string(tenant.email).trim()
  const replyTo = emailPattern.test(tenantEmail) ? tenantEmail : undefined
  const logoUrl = string(issuer.logo_url)
  const color = /^#[0-9a-f]{6}$/i.test(string(issuer.brand_color))
    ? string(issuer.brand_color)
    : '#2a4227'
  const total = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(
    totalCents / 100,
  )
  const validUntil = string(estimate.valid_until)
  const subject = `Presupuesto ${number} · ${company}`
  const text = [
    `Hola ${string(client.name)},`,
    '',
    ...(intro ? [intro, ''] : []),
    `Te enviamos el presupuesto ${number} para «${title}».`,
    `Total: ${total} (IVA incluido). Válido hasta ${validUntil}.`,
    ...(link ? ['', `Puedes verlo y aceptarlo aquí: ${link}`] : []),
    '',
    'Quedamos a tu disposición para cualquier duda.',
    signature,
  ].join('\n')
  const delivery = { to, subject, text, fromName, replyTo, brand: { color, logoUrl, company } }
  // A successful publication changes status, not the content the user approved.
  const { status: _status, ...document } = estimate
  const binding = { snapshot: { ...snapshot, estimate: document }, delivery }
  return {
    delivery,
    binding,
    snapshot,
    updatedAt,
    preview: { number, title, to, subject, totalCents, draft, channel: 'email' as const },
  }
}

type ReviewError =
  | 'not_found'
  | 'no_client_email'
  | 'publication_invalid'
  | 'publication_missing'
  | 'publication_failed'
  | 'review_changed'
  | 'published_review_changed'
  | 'send_failed'

export class EstimateEmailReviewError extends Error {
  constructor(
    readonly status: number,
    readonly code: ReviewError,
  ) {
    super(code)
  }
}

// Stable object key ordering; order in sections, lines and milestones is significant.
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    const record = value as JsonObject
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((k) => [k, canonical(record[k])]),
    )
  }
  return value
}

type ReviewDependencies = {
  scope: string
  secret: string
  inspect: () => Promise<PreparedEstimateEmail>
  publish: (reviewed: PreparedEstimateEmail) => Promise<void>
  deliver: (prepared: PreparedEstimateEmail['delivery'], idempotencyKey: string) => Promise<void>
  now?: () => number
  nonce?: () => string
}

export async function executeConfirmedEstimateEmail(
  action: ConfirmedEmailAction,
  dependencies: ReviewDependencies,
) {
  const current = await dependencies.inspect()
  const now = dependencies.now ?? Date.now
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(dependencies.secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
  const payload = (expiry: number, nonce: string, binding: unknown) =>
    encoder.encode(
      JSON.stringify(['estimate-email-v1', dependencies.scope, expiry, nonce, canonical(binding)]),
    )
  if (action.mode === 'preview') {
    const expiry = now() + reviewDurationMs
    const nonce = dependencies.nonce?.() ?? crypto.randomUUID()
    const signature = await crypto.subtle.sign('HMAC', key, payload(expiry, nonce, current.binding))
    const mac = Array.from(new Uint8Array(signature), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('')
    return { ...current.preview, token: `${expiry}.${nonce}.${mac}` }
  }
  const [, expiryText, nonce, mac] = tokenPattern.exec(action.token) ?? []
  const expiry = Number(expiryText)
  if (!nonce || !mac || expiry <= now() || expiry > now() + reviewDurationMs)
    throw new EstimateEmailReviewError(409, 'review_changed')
  const signature = Uint8Array.from(mac.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16))
  const matches = (prepared: PreparedEstimateEmail) =>
    crypto.subtle.verify('HMAC', key, signature, payload(expiry, nonce, prepared.binding))
  if (!(await matches(current))) throw new EstimateEmailReviewError(409, 'review_changed')

  let confirmed = current
  if (current.preview.draft) {
    await dependencies.publish(current)
    // The immutable row is authoritative. A concurrent child/tenant/client edit must not be emailed.
    try {
      confirmed = await dependencies.inspect()
      if (confirmed.preview.draft || !(await matches(confirmed)))
        throw new EstimateEmailReviewError(409, 'published_review_changed')
    } catch {
      throw new EstimateEmailReviewError(409, 'published_review_changed')
    }
  }
  await dependencies.deliver(confirmed.delivery, `estimate-email-review-${nonce}`)
  return { to: confirmed.delivery.to }
}
