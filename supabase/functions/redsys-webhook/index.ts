/**
 * Aviso de Redsys tras cada cobro. Se despliega con --no-verify-jwt: la autenticidad
 * la da la firma de Redsys, no un token de usuario.
 */
import { createClient } from 'npm:@supabase/supabase-js@2'

import { readOnboardingSandboxConfig } from '../_shared/redsys-onboarding-sandbox.ts'
import {
  isSuccess,
  readNotification,
  readRedsysConfig,
  redsysTerminalMatches,
  sealReference,
} from '../_shared/redsys.ts'

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response('Método no permitido', { status: 405 })
  const url = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const sandbox = new URL(request.url).searchParams.get('mode') === 'test'
  const config = sandbox ? readOnboardingSandboxConfig() : readRedsysConfig()
  if (!url || !serviceKey || !config) return new Response('Sin configurar', { status: 500 })

  let parameters = ''
  let signature = ''
  if ((request.headers.get('content-type') ?? '').includes('json')) {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    parameters = typeof body.Ds_MerchantParameters === 'string' ? body.Ds_MerchantParameters : ''
    signature = typeof body.Ds_Signature === 'string' ? body.Ds_Signature : ''
  } else {
    const form = await request.formData().catch(() => null)
    const rawParameters = form?.get('Ds_MerchantParameters')
    const rawSignature = form?.get('Ds_Signature')
    parameters = typeof rawParameters === 'string' ? rawParameters : ''
    signature = typeof rawSignature === 'string' ? rawSignature : ''
  }

  if (config.environment !== (sandbox ? 'test' : 'prod'))
    return new Response('Entorno de prueba', { status: 409 })

  const notice = readNotification(config, parameters, signature)
  if (!notice) return new Response('Firma no válida', { status: 400 })
  if (
    notice.merchantCode !== config.merchantCode ||
    !redsysTerminalMatches(notice.terminal, config.terminal) ||
    notice.currency !== config.currency
  ) {
    return new Response('Contexto no válido', { status: 400 })
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } })
  if (sandbox) {
    // The test merchant never settles a billing payment, even with a valid signature.
    const { error } = await admin.rpc('confirm_redsys_onboarding_test', {
      p_order: notice.order,
      p_amount: notice.amountCents,
      p_success: isSuccess(notice.code),
    })
    return error
      ? new Response('No se pudo confirmar la prueba', { status: 500 })
      : new Response('ok', { status: 200 })
  }
  const { data: payment, error: paymentError } = await admin
    .from('billing_payments')
    .select('amount_cents')
    .eq('merchant_order', notice.order)
    .maybeSingle()
  if (paymentError) return new Response('No se pudo verificar la operación', { status: 500 })
  if (!payment) return new Response('Operación desconocida', { status: 200 })
  if (payment.amount_cents !== notice.amountCents)
    return new Response('Importe no coincide', { status: 400 })

  const succeeded = isSuccess(notice.code)
  const { error } = await admin.rpc('apply_billing_payment', {
    p_order: notice.order,
    p_succeeded: succeeded,
    p_code: notice.code,
    p_reference:
      succeeded && notice.identifier
        ? sealReference({ identifier: notice.identifier, cofTxnId: notice.cofTxnId })
        : null,
  })
  if (error) return new Response('No se pudo aplicar', { status: 500 })
  return new Response('ok', { status: 200 })
})
