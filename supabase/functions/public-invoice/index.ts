/** Read-only customer view of an issued invoice behind a revocable bearer link. */
import { createClient } from 'npm:@supabase/supabase-js@2'

const tokenPattern = /^[0-9a-f]{64}$/
const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('APP_URL') ?? '',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  Vary: 'Origin',
}

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' })
  const url = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !serviceKey) return reply(500, { error: 'not_configured' })
  const input = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const token = typeof input?.token === 'string' ? input.token : ''
  if (!tokenPattern.test(token)) return reply(404, { error: 'not_found' })

  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  const tokenHash = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } })
  const { data: link, error: linkError } = await admin
    .from('invoice_public_links')
    .select('tenant_id,invoice_id,expires_at,revoked_at')
    .eq('token_hash', tokenHash)
    .maybeSingle()
  if (linkError) return reply(500, { error: 'lookup_failed' })
  if (!link || link.revoked_at || new Date(link.expires_at).getTime() <= Date.now())
    return reply(404, { error: 'not_found' })

  const { data: row, error: invoiceError } = await admin
    .from('invoices')
    .select('number,concept,total_cents,paid_cents,vat_rate,issued_at,due_date,document_snapshot')
    .eq('id', link.invoice_id)
    .eq('tenant_id', link.tenant_id)
    .maybeSingle()
  if (invoiceError) return reply(500, { error: 'invoice_lookup_failed' })
  if (!row) return reply(404, { error: 'not_found' })
  const rawSnapshot = row.document_snapshot as Record<string, unknown> | null
  const rawIssuer = rawSnapshot?.issuer as Record<string, unknown> | undefined
  const rawClient = rawSnapshot?.client as Record<string, unknown> | undefined
  if (!rawIssuer || !rawClient) return reply(404, { error: 'document_unavailable' })

  const issuer = {
    name: text(rawIssuer.name),
    legalName: text(rawIssuer.legalName),
    taxId: text(rawIssuer.taxId),
    email: text(rawIssuer.email),
    phone: text(rawIssuer.phone),
    address: text(rawIssuer.address),
    postalCode: text(rawIssuer.postalCode),
    city: text(rawIssuer.city),
    website: text(rawIssuer.website),
    iban: text(rawIssuer.iban),
    brandColor: text(rawIssuer.brandColor),
    logoUrl: text(rawIssuer.logoUrl),
    documentFooter: text(rawIssuer.documentFooter),
  }
  const client = {
    name: text(rawClient.name),
    taxId: text(rawClient.taxId),
    address: text(rawClient.address),
    email: text(rawClient.email),
  }
  const snapshot = {
    source: rawSnapshot?.source === 'issuance' ? 'issuance' : 'migration',
    capturedAt: text(rawSnapshot?.capturedAt),
    ...(rawSnapshot?.design ? { design: rawSnapshot.design } : {}),
    ...(rawSnapshot?.appearance ? { appearance: rawSnapshot.appearance } : {}),
    issuer,
    client,
    estimateNumber: text(rawSnapshot?.estimateNumber),
    ...(typeof rawSnapshot?.workTitle === 'string' ? { workTitle: rawSnapshot.workTitle } : {}),
    ...(typeof rawSnapshot?.extraDescription === 'string'
      ? { extraDescription: rawSnapshot.extraDescription }
      : {}),
    ...(typeof rawSnapshot?.contractTitle === 'string'
      ? { contractTitle: rawSnapshot.contractTitle }
      : {}),
    ...(typeof rawSnapshot?.contractPeriodStart === 'string'
      ? { contractPeriodStart: rawSnapshot.contractPeriodStart }
      : {}),
    ...(typeof rawSnapshot?.contractPeriodEnd === 'string'
      ? { contractPeriodEnd: rawSnapshot.contractPeriodEnd }
      : {}),
  }

  return reply(200, {
    invoice: {
      id: 'public',
      tenant_id: 'public',
      number: row.number,
      estimate_id: null,
      milestone_id: null,
      work_extra_id: null,
      contract_period_id: null,
      client_id: 'public',
      concept: row.concept,
      total_cents: row.total_cents,
      paid_cents: row.paid_cents,
      vat_rate: row.vat_rate,
      email_accepted_at: null,
      issued_at: row.issued_at,
      due_date: row.due_date,
      document_snapshot: snapshot,
    },
    tenant: {
      id: 'public',
      name: issuer.name,
      tax_id: issuer.taxId,
      email: issuer.email,
      phone: issuer.phone,
      default_vat_rate: 0,
      default_deposit_percent: 0,
      next_estimate_number: 0,
    },
  })
})
