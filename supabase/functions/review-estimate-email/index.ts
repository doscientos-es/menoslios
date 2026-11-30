// This endpoint is separate from send-document, whose legacy body enqueues delivery immediately.
import { createClient } from 'npm:@supabase/supabase-js@2'

import {
  estimateEmailAppOrigin,
  EstimateEmailReviewError,
  executeConfirmedEstimateEmail,
  prepareEstimateEmail,
  readConfirmedEmailAction,
} from '../_shared/confirmed-estimate-email.ts'
import { inviteCorsHeaders } from '../_shared/invite-cors.ts'
import { sendEmail } from '../_shared/resend.ts'

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const emailPattern = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/
const deliverySettings = 'email, email_from_name, email_signature, estimate_email_intro'

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Escape every recipient/document string before rendering the outbound HTML. */
function toHtml(text: string, brand: { color: string; logoUrl: string; company: string }) {
  const logo = brand.logoUrl.startsWith('https://')
    ? `<img src="${escapeHtml(brand.logoUrl)}" alt="${escapeHtml(brand.company)}" style="display:block;max-height:48px;max-width:180px;margin:0 0 16px">`
    : ''
  return `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a;border-top:4px solid ${brand.color};padding-top:16px">${logo}${text
    .split('\n')
    .map((line) => (line ? `<p style="margin:0 0 8px">${escapeHtml(line)}</p>` : '<br>'))
    .join('')}</div>`
}

Deno.serve(async (request) => {
  const appOrigin = estimateEmailAppOrigin(Deno.env.get('MENOSLIOS_ESTIMATE_EMAIL_APP_URL'))
  const corsHeaders = inviteCorsHeaders(request, appOrigin ?? undefined, undefined)
  const reply = (status: number, body: Record<string, unknown>) =>
    Response.json(body, { status, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } })

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' })
  if (!appOrigin) return reply(500, { error: 'not_configured' })
  if (request.headers.has('Origin') && !corsHeaders['Access-Control-Allow-Origin'])
    return reply(403, { error: 'forbidden' })

  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const authorization = request.headers.get('Authorization')
  if (!url || !anonKey || !serviceKey) return reply(500, { error: 'not_configured' })
  if (!authorization || !/^Bearer [^\s]+$/.test(authorization) || authorization.length > 8192)
    return reply(401, { error: 'unauthorized' })

  const input = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const id = typeof input?.id === 'string' ? input.id : ''
  const tenantId = typeof input?.tenantId === 'string' ? input.tenantId : ''
  const reviewAction = readConfirmedEmailAction(input?.action)
  if (
    !input ||
    Object.keys(input).length !== 3 ||
    !uuidPattern.test(id) ||
    !uuidPattern.test(tenantId) ||
    !reviewAction
  )
    return reply(400, { error: 'invalid_input' })

  const asCaller = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
  })
  const { data: caller } = await asCaller.auth.getUser()
  if (!caller.user) return reply(401, { error: 'unauthorized' })
  const actorId = caller.user.id
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } })
  const { data: member } = await admin
    .from('memberships')
    .select('role')
    .eq('tenant_id', tenantId)
    .eq('user_id', actorId)
    .maybeSingle()
  if (member?.role !== 'admin') return reply(403, { error: 'forbidden' })

  try {
    const result = await executeConfirmedEstimateEmail(reviewAction, {
      scope: JSON.stringify([actorId, tenantId, id]),
      secret: serviceKey,
      inspect: async () => {
        const { data: row, error: readError } = await admin
          .from('estimates')
          .select('id, tenant_id, client_id, status, updated_at, public_token')
          .eq('id', id)
          .eq('tenant_id', tenantId)
          .maybeSingle()
        if (readError || !row) throw new EstimateEmailReviewError(404, 'not_found')
        const draft = row.status === 'draft'
        const [version, contact, settings] = await Promise.all([
          draft
            ? admin.rpc('estimate_publication_snapshot', { p_estimate_id: id })
            : admin
                .from('estimate_publications')
                .select('snapshot')
                .eq('estimate_id', id)
                .eq('tenant_id', tenantId)
                .maybeSingle(),
          admin
            .from('clients')
            .select('email')
            .eq('id', row.client_id)
            .eq('tenant_id', tenantId)
            .maybeSingle(),
          admin.from('tenants').select(deliverySettings).eq('id', tenantId).maybeSingle(),
        ])
        if (version.error)
          throw new EstimateEmailReviewError(
            draft ? 422 : 500,
            draft ? 'publication_invalid' : 'publication_missing',
          )
        const snapshot = draft ? version.data : version.data?.snapshot
        if (!snapshot || !settings.data)
          throw new EstimateEmailReviewError(500, 'publication_missing')
        if (
          snapshot.estimate?.client_id !== row.client_id ||
          snapshot.estimate?.tenant_id !== tenantId
        )
          throw new EstimateEmailReviewError(409, 'review_changed')
        const to = (contact.data?.email ?? '').trim()
        if (contact.error || !emailPattern.test(to))
          throw new EstimateEmailReviewError(422, 'no_client_email')
        if (!row.public_token) throw new EstimateEmailReviewError(500, 'publication_invalid')
        const prepared = prepareEstimateEmail({
          snapshot,
          to,
          tenant: settings.data,
          link: `${appOrigin}/p/${row.public_token}`,
          draft,
          updatedAt: row.updated_at,
        })
        if (!prepared) throw new EstimateEmailReviewError(422, 'publication_invalid')
        return prepared
      },
      publish: async (reviewed) => {
        const { error } = await admin.rpc('publish_confirmed_estimate_email', {
          p_tenant_id: tenantId,
          p_estimate_id: id,
          p_actor_id: actorId,
          p_expected_updated_at: reviewed.updatedAt,
          p_expected_email: reviewed.delivery.to,
          p_reviewed_snapshot: reviewed.snapshot,
        })
        if (error?.code === 'P0409') throw new EstimateEmailReviewError(409, 'review_changed')
        if (error) throw new EstimateEmailReviewError(422, 'publication_failed')
      },
      deliver: async ({ brand, ...delivery }, idempotencyKey) => {
        try {
          await sendEmail({ ...delivery, html: toHtml(delivery.text, brand), idempotencyKey })
        } catch {
          throw new EstimateEmailReviewError(502, 'send_failed')
        }
        const { error: markError } = await admin
          .from('estimates')
          .update({ email_sent_at: new Date().toISOString() })
          .eq('id', id)
          .eq('tenant_id', tenantId)
        if (markError) {
          // eslint-disable-next-line no-console -- the provider accepted the message; don't cause a blind resend
          console.error('review-estimate-email: correo aceptado, marcador pendiente')
        }
      },
    })
    return reply(200, result)
  } catch (error) {
    if (error instanceof EstimateEmailReviewError) return reply(error.status, { error: error.code })
    return reply(500, { error: 'review_failed' })
  }
})
