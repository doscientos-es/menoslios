/**
 * Pagos con Redsys. Solo los administradores de la empresa pueden usarla.
 *
 * checkout/change/retry send the amount confirmed by the customer; the database verifies it.
 * cancel/resume/undo manage already scheduled subscription changes.
 * Secretos: REDSYS_*, APP_URL, MENOSLIOS_ONBOARDING_PAYMENTS_LIVE.
 */
import { createClient } from 'npm:@supabase/supabase-js@2'

import { billingOrigin, menosliosOrigin } from '../_shared/billing-origin.ts'
import {
  onboardingSandboxEnabled,
  readOnboardingSandboxConfig,
} from '../_shared/redsys-onboarding-sandbox.ts'
import {
  firstPaymentForm,
  hasUsableRedsysReferenceKey,
  newMerchantOrder,
  readRedsysConfig,
} from '../_shared/redsys.ts'
import { renamedEnv } from '../_shared/renamed-env.ts'
import { prepareCharge } from '../_shared/subscription-invoices.ts'

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

Deno.serve(async (request) => {
  const origin = billingOrigin(request.headers.get('Origin'), Deno.env.get('APP_URL'))
  const corsHeaders = {
    ...(origin ? { 'Access-Control-Allow-Origin': origin } : {}),
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
  const reply = (status: number, body: Record<string, unknown>) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (request.method !== 'POST') return reply(405, { error: 'Método no permitido' })

  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const appUrl = origin ?? menosliosOrigin
  const authorization = request.headers.get('Authorization')
  if (!url || !anonKey || !serviceKey) return reply(500, { error: 'Función sin configurar' })
  if (!authorization) return reply(401, { error: 'Inicia sesión' })

  const asCaller = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
  })
  const { data: caller } = await asCaller.auth.getUser()
  if (!caller.user) return reply(401, { error: 'Sesión no válida' })

  const input = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const tenantId = typeof input?.tenantId === 'string' ? input.tenantId : ''
  if (!uuidPattern.test(tenantId)) return reply(400, { error: 'Datos no válidos' })

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } })
  const order = newMerchantOrder()
  const action = typeof input?.action === 'string' ? input.action : null
  const isOnboarding = action === 'onboarding-checkout'
  const isCharge = isOnboarding || action === 'checkout' || action === 'retry'
  const modules = input?.modules
  if (action === 'onboarding-sandbox-status' || action === 'onboarding-sandbox-checkout') {
    // This route always uses the test merchant and never enters real billing or fiscal preflight.
    if (!origin) return reply(403, { error: 'Origen no autorizado' })
    const config = readOnboardingSandboxConfig()
    if (action === 'onboarding-sandbox-status') {
      if (!onboardingSandboxEnabled()) return reply(200, { status: null })
      const { data: status, error } = await admin.rpc('redsys_onboarding_test_status', {
        p_tenant: tenantId,
        p_actor: caller.user.id,
      })
      return error
        ? reply(503, { error: 'No se pudo comprobar el estado de la prueba.' })
        : reply(200, { status: status && !config ? 'unavailable' : status })
    }
    if (!config) return reply(503, { error: 'El TPV de prueba no está configurado.' })
    if (
      !Array.isArray(modules) ||
      modules.length > 3 ||
      modules.some((code) => typeof code !== 'string')
    )
      return reply(400, { error: 'Módulos no válidos' })
    const { data: amount, error } = await admin.rpc('reserve_redsys_onboarding_test', {
      p_tenant: tenantId,
      p_actor: caller.user.id,
      p_order: order,
      p_period: typeof input?.interval === 'string' ? input.interval : null,
      p_seats:
        typeof input?.seats === 'number' && Number.isSafeInteger(input.seats) ? input.seats : null,
      p_expected_total:
        typeof input?.total === 'number' && Number.isSafeInteger(input.total) ? input.total : null,
      p_modules: [...new Set(modules as string[])],
    })
    if (error?.code === '42501') return reply(403, { error: error.message })
    if (error && ['P0001', '22023'].includes(error.code))
      return reply(409, { error: error.message })
    if (error || typeof amount !== 'number' || amount <= 0)
      return reply(503, { error: 'No se pudo preparar el pago de prueba. No se ha cobrado nada.' })
    return reply(200, {
      form: firstPaymentForm({
        config,
        order,
        amountCents: amount,
        notifyUrl: `${url}/functions/v1/redsys-webhook?mode=test`,
        okUrl: `${appUrl}/bienvenida?pago=prueba`,
        koUrl: `${appUrl}/bienvenida?pago=prueba`,
        requestReference: false,
      }),
    })
  }
  if (isOnboarding) {
    if (Deno.env.get('MENOSLIOS_ONBOARDING_PAYMENTS_LIVE') !== 'true')
      return reply(409, {
        error: 'La contratación todavía no está abierta. No se ha iniciado ningún cobro.',
      })
    if (!hasUsableRedsysReferenceKey())
      return reply(503, {
        error: 'El método de pago aún no está preparado. No se ha iniciado ningún cobro.',
      })
    const bookingUrl = renamedEnv('CAL_BOOKING_URL')
    const eventType = renamedEnv('CAL_EVENT_TYPE_ID')
    const secret = renamedEnv('CAL_WEBHOOK_SECRET')
    if (
      !bookingUrl ||
      bookingUrl !== input?.bookingUrl ||
      !eventType ||
      !/^\d+$/.test(eventType) ||
      !secret
    )
      return reply(409, {
        error: 'La agenda de puesta en marcha no está disponible. No se ha iniciado ningún cobro.',
      })
    if (
      !Array.isArray(modules) ||
      modules.length > 3 ||
      modules.some(
        (code: unknown) =>
          typeof code !== 'string' || !['workers', 'procurement', 'ai'].includes(code),
      )
    )
      return reply(400, { error: 'Módulos no válidos' })
  }
  if (!isOnboarding && isCharge) {
    const { data: onboarding, error: onboardingError } = await asCaller.rpc(
      'company_onboarding_status',
      { p_tenant: tenantId },
    )
    if (onboardingError) return reply(403, { error: 'No se pudo comprobar el alta' })
    if (onboarding && onboarding.stage !== 'complete') {
      return reply(409, { error: 'Continúa en el alta guiada para activar tu empresa.' })
    }
  }
  const config = readRedsysConfig()
  if (!config) return reply(503, { error: 'El TPV no está configurado.' })
  let chargePreparation = null
  if (isCharge) {
    if (config.environment !== 'prod' || config.currency !== '978') {
      return reply(409, { error: 'El cobro de suscripciones no está habilitado.' })
    }
    // RLS restricts the preflight (which can create a CRM client) to this company's admins.
    const prepared = await prepareCharge(asCaller, tenantId, admin)
    if (!prepared.profile) return reply(409, { error: prepared.message })
    chargePreparation = prepared
  }
  const args = {
    p_tenant: tenantId,
    p_actor: caller.user.id,
    p_action: action,
    p_plan: typeof input?.plan === 'string' ? input.plan : null,
    p_period: typeof input?.interval === 'string' ? input.interval : null,
    p_seats:
      typeof input?.seats === 'number' && Number.isSafeInteger(input.seats) ? input.seats : null,
    p_expected_total:
      typeof input?.total === 'number' && Number.isSafeInteger(input.total) ? input.total : null,
    p_order: order,
  }
  const { data: amount, error } = chargePreparation
    ? isOnboarding
      ? await admin.rpc('reserve_onboarding_payment_in_mode', {
          p_tenant: tenantId,
          p_recipient: chargePreparation.profile,
          p_invoice_mode: chargePreparation.invoiceMode,
          p_order: order,
          p_actor: caller.user.id,
          p_period: args.p_period,
          p_seats: args.p_seats,
          p_expected_total: args.p_expected_total,
          p_modules: [...new Set(modules as string[])],
        })
      : await admin.rpc('reserve_subscription_payment_in_mode', {
          ...args,
          p_recipient: chargePreparation.profile,
          p_invoice_mode: chargePreparation.invoiceMode,
        })
    : await admin.rpc('billing_manage', args)
  if (error) {
    if (error.code === '42501')
      return reply(403, { error: 'Solo un administrador puede gestionar el plan' })
    if (['P0001', 'P0403', '22023'].includes(error.code))
      return reply(409, { error: error.message })
    return reply(500, { error: 'No se pudo gestionar la facturación' })
  }
  if (!isCharge) return reply(200, { ok: true })
  // A zero total has already been settled atomically by the reservation RPC.
  if (amount === 0) return reply(200, { ok: true, paidByBalance: true })
  if (typeof amount !== 'number' || amount < 0) return reply(500, { error: 'Precio no disponible' })

  const form = firstPaymentForm({
    config,
    order,
    amountCents: amount,
    notifyUrl: `${url}/functions/v1/redsys-webhook`,
    okUrl: isOnboarding ? `${appUrl}/bienvenida?pago=ok` : `${appUrl}/ajustes?pago=ok`,
    koUrl: isOnboarding
      ? `${appUrl}/bienvenida?pago=cancelado`
      : `${appUrl}/ajustes?pago=cancelado`,
  })
  return reply(200, { form })
})
