/**
 * Página pública del presupuesto: el cliente ve el presupuesto y lo acepta o rechaza sin tener cuenta.
 * La única credencial es el token del enlace (uuid aleatorio). Solo se exponen los datos que ya salen
 * en el documento del cliente; el IBAN capturado se comparte solo después de aceptar.
 *
 * Body: { token: uuid, action: 'view' | 'accept' | 'reject' | 'request_changes', name?: string, message?: string, operationId?: uuid, signature?: strokes, fiscal?: object }
 * Respuesta: 200 { estimate, tenant, client } | 4xx { error: 'not_found' | 'expired' | 'already_responded' | ... }
 */
import { createClient } from 'npm:@supabase/supabase-js@2'

import { todayInMadrid } from '../_shared/business-date.ts'
import { publicEstimateDocument } from '../_shared/public-estimate-document.ts'
import { sendEmail } from '../_shared/resend.ts'

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('APP_URL') ?? '',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
}

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

const tenantColumns =
  'id, name, legal_name, tax_id, email, phone, address, postal_code, city, website, brand_color, logo_url, document_footer'
const estimateColumns = `id, tenant_id, number, client_id, title, status, valid_until,
  responded_at, responded_by, responded_signature, viewed_at`

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  )
const stringValue = (value: unknown): string => (typeof value === 'string' ? value : '')

async function notifyViewed(
  estimate: Record<string, unknown>,
  tenant: Record<string, unknown> | null,
  client: Record<string, unknown> | null,
) {
  const to = typeof tenant?.email === 'string' ? tenant.email : ''
  if (!to) return
  const who = stringValue(client?.name) || 'Tu cliente'
  const title = `${String(estimate.number)} · ${String(estimate.title)}`
  const appUrl = Deno.env.get('APP_URL')
  const link = appUrl ? `${appUrl.replace(/\/$/, '')}/presupuestos/${String(estimate.id)}` : ''
  const text = `${who} acaba de abrir el presupuesto ${title}. Es un buen momento para llamarle.${link ? `\n\n${link}` : ''}`
  const html = `<p>${escapeHtml(who)} <strong>acaba de abrir</strong> el presupuesto ${escapeHtml(title)}. Es un buen momento para llamarle.</p>${
    link ? `<p><a href="${escapeHtml(link)}">Abrir presupuesto</a></p>` : ''
  }`
  await sendEmail({
    to,
    subject: `Han abierto tu presupuesto: ${title}`,
    html,
    text,
    fromName: 'Ábaco',
  })
}

async function notifyOwner(
  estimate: Record<string, unknown>,
  tenant: Record<string, unknown> | null,
  client: Record<string, unknown> | null,
  accepted: boolean,
) {
  const to = typeof tenant?.email === 'string' ? tenant.email : ''
  if (!to) return
  const who = stringValue(estimate.responded_by) || stringValue(client?.name) || 'Tu cliente'
  const verb = accepted ? 'ha aceptado' : 'ha rechazado'
  const title = `${String(estimate.number)} · ${String(estimate.title)}`
  const appUrl = Deno.env.get('APP_URL')
  const link = appUrl ? `${appUrl.replace(/\/$/, '')}/presupuestos/${String(estimate.id)}` : ''
  const note = accepted ? ' La aceptación ya está disponible en Ábaco.' : ''
  const text = `${who} ${verb} el presupuesto ${title}.${note}${link ? `\n\n${link}` : ''}`
  const html = `<p>${escapeHtml(who)} <strong>${verb}</strong> el presupuesto ${escapeHtml(title)}.${escapeHtml(note)}</p>${
    link ? `<p><a href="${escapeHtml(link)}">Abrir presupuesto</a></p>` : ''
  }`
  await sendEmail({
    to,
    subject: `${accepted ? 'Aceptado' : 'Rechazado'}: ${title}`,
    html,
    text,
    fromName: 'Ábaco',
  })
}

async function notifyChangeRequest(
  estimate: Record<string, unknown>,
  tenant: Record<string, unknown> | null,
  client: Record<string, unknown> | null,
  name: string,
  message: string,
) {
  const to = typeof tenant?.email === 'string' ? tenant.email : ''
  if (!to) return
  const title = `${String(estimate.number)} · ${String(estimate.title)}`
  const who = name || stringValue(client?.name) || 'Tu cliente'
  const appUrl = Deno.env.get('APP_URL')
  const link = appUrl ? `${appUrl.replace(/\/$/, '')}/presupuestos/${String(estimate.id)}` : ''
  const text = `${who} ha pedido cambios en el presupuesto ${title}.\n\n${message}${link ? `\n\n${link}` : ''}`
  const html = `<p>${escapeHtml(who)} ha pedido cambios en el presupuesto <strong>${escapeHtml(title)}</strong>.</p><blockquote>${escapeHtml(message)}</blockquote>${link ? `<p><a href="${escapeHtml(link)}">Abrir presupuesto</a></p>` : ''}`
  await sendEmail({
    to,
    subject: `Solicitud de cambios: ${title}`,
    html,
    text,
    fromName: 'Ábaco',
  })
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' })

  const url = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !serviceKey) return reply(500, { error: 'not_configured' })

  const input = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const token = typeof input?.token === 'string' ? input.token : ''
  const action = input?.action
  if (
    !uuidPattern.test(token) ||
    (action !== 'view' &&
      action !== 'accept' &&
      action !== 'reject' &&
      action !== 'request_changes')
  ) {
    return reply(400, { error: 'invalid_input' })
  }
  const name = typeof input?.name === 'string' ? input.name.trim() : ''
  const message = typeof input?.message === 'string' ? input.message.trim() : ''
  const operationId = typeof input?.operationId === 'string' ? input.operationId : ''
  const signature = input?.signature
  if (
    action === 'request_changes' &&
    (!uuidPattern.test(operationId) ||
      name.length < 2 ||
      name.length > 120 ||
      message.length < 2 ||
      message.length > 1000)
  ) {
    return reply(422, { error: 'change_request_invalid' })
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } })

  const { data: estimate, error: estimateError } = await admin
    .from('estimates')
    .select(estimateColumns)
    .eq('public_token', token)
    .maybeSingle()
  if (estimateError) return reply(500, { error: 'lookup_failed' })
  // Un borrador no es público: se responde igual que si el enlace no existiera.
  if (!estimate || estimate.status === 'draft') return reply(404, { error: 'not_found' })
  const { data: publication, error: publicationError } = await admin
    .from('estimate_publications')
    .select('snapshot, source')
    .eq('estimate_id', estimate.id)
    .eq('tenant_id', estimate.tenant_id)
    .maybeSingle()
  if (publicationError || !publication) return reply(500, { error: 'publication_missing' })
  const snapshot = publication.snapshot as Record<string, Record<string, unknown>>
  const publishedEstimate = snapshot.estimate
  const publishedTenant = snapshot.tenant
  const publishedClient = snapshot.client
  if (!publishedEstimate || !publishedTenant || !publishedClient)
    return reply(500, { error: 'publication_invalid' })

  // The review state belongs to the published estimate, not to the screen that created it.
  async function hasPendingChangeRequest(): Promise<boolean | null> {
    const { data, error } = await admin
      .from('estimate_change_requests')
      .select('id')
      .eq('estimate_id', estimate.id)
      .eq('tenant_id', estimate.tenant_id)
      .is('reviewed_at', null)
      .limit(1)
    return error ? null : Boolean(data?.length)
  }

  let changeRequestCreated = false
  if (action === 'request_changes') {
    if (estimate.status !== 'sent')
      return reply(409, { error: 'already_responded', status: estimate.status })
    if (String(estimate.valid_until) < todayInMadrid()) return reply(409, { error: 'expired' })
    const { data: result, error: requestError } = await admin.rpc(
      'create_public_estimate_change_request',
      {
        p_tenant_id: estimate.tenant_id,
        p_estimate_id: estimate.id,
        p_public_token: token,
        p_operation_id: operationId,
        p_requester_name: name,
        p_message: message,
      },
    )
    if (requestError) {
      if (requestError.code === 'P0409') return reply(409, { error: 'change_request_pending' })
      if (requestError.code === 'P0002') return reply(404, { error: 'not_found' })
      return reply(500, { error: 'change_request_failed' })
    }
    changeRequestCreated = (result as { created?: unknown } | null)?.created === true
  } else if (action !== 'view') {
    if (estimate.status !== 'sent')
      return reply(409, { error: 'already_responded', status: estimate.status })
    if (String(estimate.valid_until) < todayInMadrid()) return reply(409, { error: 'expired' })
    const pending = await hasPendingChangeRequest()
    if (pending === null) return reply(500, { error: 'lookup_failed' })
    if (pending) return reply(409, { error: 'change_request_pending' })
    if (action === 'accept' && name.length < 2) return reply(422, { error: 'name_required' })
    if (name.length > 120) return reply(422, { error: 'name_too_long' })
    if (action === 'accept' && !isValidSignature(signature))
      return reply(422, { error: 'signature_invalid' })

    if (action === 'accept') {
      const { data: respondedAt, error: responseError } = await admin.rpc(
        'accept_public_estimate_with_fiscal',
        {
          p_public_token: token,
          p_responded_by: name,
          p_signature: signature,
          p_fiscal: input?.fiscal ?? null,
        },
      )
      if (responseError) {
        if (responseError.code === 'P0422') {
          return reply(422, {
            error: 'fiscal_data_required',
            fiscal_requirements: fiscalErrorRequirements(responseError.details),
          })
        }
        if (responseError.code === '22023') return reply(422, { error: 'fiscal_data_invalid' })
        if (responseError.code === 'P0410') return reply(409, { error: 'expired' })
        if (responseError.code === 'P0409') return reply(409, { error: 'already_responded' })
        if (responseError.code === 'P0002') return reply(404, { error: 'not_found' })
        return reply(500, { error: 'response_failed' })
      }
      estimate.status = 'accepted'
      estimate.responded_at = respondedAt
      estimate.responded_by = name
      estimate.responded_signature = signature
    } else {
      const respondedAt = new Date().toISOString()
      const { data: updated, error: updateError } = await admin
        .from('estimates')
        .update({
          status: 'rejected',
          responded_at: respondedAt,
          responded_by: name || null,
          responded_signature: null,
        })
        .eq('id', estimate.id)
        .eq('status', 'sent')
        .select('id')
      if (updateError) return reply(500, { error: 'response_failed' })
      if (!updated?.length) return reply(409, { error: 'already_responded' })
      estimate.status = 'rejected'
      estimate.responded_at = respondedAt
      estimate.responded_by = name || null
      estimate.responded_signature = null
    }
  }

  let changeRequestPending = false
  if (estimate.status === 'sent') {
    const pending = await hasPendingChangeRequest()
    if (pending === null) return reply(500, { error: 'lookup_failed' })
    changeRequestPending = pending
  }

  // What the client owes is decided by the issued invoices, never inferred from the agreed schedule.
  let pendingInvoices: Record<string, unknown>[] | undefined
  if (estimate.status === 'accepted') {
    const { data, error } = await admin
      .from('invoices')
      .select('number, outstanding_cents, due_date')
      .eq('tenant_id', estimate.tenant_id)
      .eq('estimate_id', estimate.id)
      .gt('outstanding_cents', 0)
      .order('due_date', { ascending: true })
      .limit(10)
    if (error) return reply(500, { error: 'lookup_failed' })
    pendingInvoices = (data ?? []).map((invoice) => ({
      number: invoice.number,
      outstanding_cents: invoice.outstanding_cents,
      due_date: invoice.due_date,
    }))
  }

  let fiscalRequirements: string[] | undefined
  if (action === 'view' && estimate.status === 'sent') {
    const { data, error } = await admin.rpc('public_estimate_fiscal_requirements', {
      p_public_token: token,
    })
    if (error) return reply(500, { error: 'lookup_failed' })
    fiscalRequirements = acceptedFiscalKeys(data)
  }

  const [{ data: tenant }, { data: client }] = await Promise.all([
    admin.from('tenants').select(tenantColumns).eq('id', estimate.tenant_id).maybeSingle(),
    admin
      .from('clients')
      .select('id, tenant_id, name, address')
      .eq('id', estimate.client_id)
      .eq('tenant_id', estimate.tenant_id)
      .maybeSingle(),
  ])

  if (action === 'view' && estimate.status === 'sent' && !estimate.viewed_at) {
    // Primera apertura: se marca y se avisa al dueño una sola vez (el update solo gana si sigue sin abrir).
    const { data: marked } = await admin
      .from('estimates')
      .update({ viewed_at: new Date().toISOString() })
      .eq('id', estimate.id)
      .is('viewed_at', null)
      .select('id')
    if (marked?.length) {
      await notifyViewed(estimate, tenant, client).catch((error) => {
        // eslint-disable-next-line no-console -- único rastro del fallo del aviso en los logs de la función
        console.error(
          'public-estimate: no se pudo avisar de la apertura',
          error instanceof Error ? error.message : 'desconocido',
        )
      })
    }
  }

  if (action === 'request_changes' && changeRequestCreated) {
    await notifyChangeRequest(estimate, tenant, client, name, message).catch((error) => {
      // eslint-disable-next-line no-console -- único rastro del fallo del aviso en los logs de la función
      console.error(
        'public-estimate: no se pudo avisar de la solicitud de cambios',
        error instanceof Error ? error.message : 'desconocido',
      )
    })
  } else if (action === 'accept' || action === 'reject') {
    // Aviso al dueño. Si falla el correo, la respuesta del cliente ya está guardada y no se le molesta.
    await notifyOwner(estimate, tenant, client, action === 'accept').catch((error) => {
      // eslint-disable-next-line no-console -- único rastro del fallo del aviso en los logs de la función
      console.error(
        'public-estimate: no se pudo avisar',
        error instanceof Error ? error.message : 'desconocido',
      )
    })
  }

  // Explicit output contract: adding a database column can never expose it via the public link.
  const publicEstimate = publicEstimateDocument(publishedEstimate, estimate)
  const publicTenant = {
    id: publishedTenant.id,
    name: publishedTenant.name,
    legal_name: publishedTenant.legal_name,
    tax_id: publishedTenant.tax_id,
    email: publishedTenant.email,
    phone: publishedTenant.phone,
    address: publishedTenant.address,
    postal_code: publishedTenant.postal_code,
    city: publishedTenant.city,
    website: publishedTenant.website,
    iban: estimate.status === 'accepted' ? publishedTenant.iban : null,
    brand_color: publishedTenant.brand_color,
    logo_url: publishedTenant.logo_url,
    document_footer: publishedTenant.document_footer,
  }
  const publicClient = {
    id: publishedClient.id,
    tenant_id: publishedClient.tenant_id,
    name: publishedClient.name,
    address: publishedClient.address,
  }
  return reply(200, {
    estimate: publicEstimate,
    tenant: publicTenant,
    client: publicClient,
    publicationSource: publication.source,
    ...(fiscalRequirements?.length ? { fiscal_requirements: fiscalRequirements } : {}),
    ...(changeRequestPending ? { changeRequest: 'received' } : {}),
    ...(pendingInvoices ? { pending_invoices: pendingInvoices } : {}),
  })
})

function acceptedFiscalKeys(value: unknown): string[] {
  const keys = new Set(['name', 'taxId', 'address', 'postalCode', 'city'])
  return Array.isArray(value)
    ? value.filter((key): key is string => typeof key === 'string' && keys.has(key))
    : []
}

function fiscalErrorRequirements(details: unknown): string[] {
  if (typeof details !== 'string') return []
  try {
    return acceptedFiscalKeys(JSON.parse(details))
  } catch {
    return []
  }
}

function isValidSignature(value: unknown): value is Array<Array<{ x: number; y: number }>> {
  if (!Array.isArray(value) || value.length < 1 || value.length > 10) return false
  let points = 0
  let hasDrawnStroke = false
  for (const stroke of value) {
    if (!Array.isArray(stroke) || stroke.length < 1) return false
    if (stroke.length > 1) hasDrawnStroke = true
    points += stroke.length
    if (points > 300) return false
    for (const point of stroke) {
      if (
        !point ||
        typeof point !== 'object' ||
        typeof point.x !== 'number' ||
        typeof point.y !== 'number' ||
        !Number.isFinite(point.x) ||
        !Number.isFinite(point.y) ||
        point.x < 0 ||
        point.x > 1 ||
        point.y < 0 ||
        point.y > 1
      )
        return false
    }
  }
  return hasDrawnStroke
}
