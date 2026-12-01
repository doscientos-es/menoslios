/**
 * Invita a una persona a una empresa. Necesita service role, por eso vive aquí y no en el
 * navegador. Valida sesión, pertenencia y rol de quien invita antes de actuar.
 *
 * Body: { tenantId: uuid, email: string, role: 'admin' | 'user', fullName?: string, dni?: string, phone?: string }
 * El correo lo envía el hook auth-email (Resend) al llamar a inviteUserByEmail.
 */
import { createClient } from 'npm:@supabase/supabase-js@2'

import { inviteCorsHeaders } from '../_shared/invite-cors.ts'

type Role = 'admin' | 'user'
const invitable: Role[] = ['admin', 'user']
const maxPersonalFieldLength = 40
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

Deno.serve(async (request) => {
  const corsHeaders = inviteCorsHeaders(
    request,
    Deno.env.get('APP_URL'),
    Deno.env.get('INVITE_ALLOWED_ORIGINS'),
  )
  function reply(status: number, body: Record<string, unknown>) {
    return new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (request.method !== 'POST') return reply(405, { error: 'Método no permitido' })

  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const authorization = request.headers.get('Authorization')
  if (!url || !anonKey || !serviceKey) return reply(500, { error: 'Función sin configurar' })
  if (!authorization) return reply(401, { error: 'Inicia sesión para invitar' })

  // 1. Identidad real, tomada del token (nunca del body).
  const asCaller = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
  })
  const { data: caller } = await asCaller.auth.getUser()
  if (!caller.user) return reply(401, { error: 'Sesión no válida' })

  // 2. Input.
  const input = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const tenantId = typeof input?.tenantId === 'string' ? input.tenantId : ''
  const email = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : ''
  const role = input?.role as Role
  const fullName = typeof input?.fullName === 'string' ? input.fullName.trim().slice(0, 120) : ''
  if (!uuidPattern.test(tenantId) || !emailPattern.test(email) || !invitable.includes(role)) {
    return reply(400, { error: 'Datos no válidos' })
  }

  const dni = typeof input?.dni === 'string' ? input.dni.trim() : ''
  const phone = typeof input?.phone === 'string' ? input.phone.trim() : ''
  // La importación de equipo no envía datos personales. Si se incluyen, no descartarlos en silencio.
  if (
    (input?.dni !== undefined && typeof input.dni !== 'string') ||
    (input?.phone !== undefined && typeof input.phone !== 'string') ||
    dni.length > maxPersonalFieldLength ||
    phone.length > maxPersonalFieldLength ||
    (input?.dni !== undefined && !dni) ||
    (phone && !dni)
  ) {
    return reply(400, { error: 'worker_data_invalid' })
  }

  // 3. Cualquier administrador puede invitar administradores o usuarios.
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } })
  const { data: mine } = await admin
    .from('memberships')
    .select('role')
    .eq('tenant_id', tenantId)
    .eq('user_id', caller.user.id)
    .maybeSingle()
  if (!mine || mine.role !== 'admin') return reply(403, { error: 'No tienes permiso para invitar' })

  const { data: canWrite, error: accessError } = await admin.rpc('tenant_can_write', {
    p_tenant: tenantId,
  })
  if (accessError || canWrite !== true)
    return reply(409, { error: 'Activa la empresa antes de invitar' })

  // 3b. Plan: antes de enviar ningún correo, comprobar que caben más personas.
  const [{ data: tenant }, { count: members }] = await Promise.all([
    admin.from('tenants').select('plan,billing_seats').eq('id', tenantId).maybeSingle(),
    admin
      .from('memberships')
      .select('user_id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId),
  ])
  const { data: planLimit } = await admin.rpc('plan_member_limit', {
    p_plan: tenant?.plan ?? 'trial',
  })
  const limit = tenant?.billing_seats ?? planLimit
  if (typeof limit === 'number' && (members ?? 0) >= limit) {
    return reply(409, { error: 'plan_limit' })
  }

  // 4. Invitar (o reutilizar la cuenta si ya existe).
  const invite = await admin.auth.admin.inviteUserByEmail(email, {
    redirectTo: Deno.env.get('APP_URL') ?? '',
    data: fullName ? { full_name: fullName } : {},
  })
  let userId = invite.data.user?.id
  let status: 'invited' | 'added' = 'invited'
  if (invite.error || !userId) {
    const { data: existing } = await admin
      .from('profiles')
      .select('id')
      .eq('email', email)
      .maybeSingle()
    if (!existing) return reply(502, { error: 'No se pudo enviar la invitación' })
    userId = existing.id
    status = 'added'
  }

  // El RPC de servicio valida permisos y crea la pertenencia y la ficha en una transacción.
  // El Excel/CSV solo invita: no crea una ficha personal si no hay DNI.
  const { error } = dni
    ? await admin.rpc('register_invited_worker', {
        p_tenant_id: tenantId,
        p_worker_id: userId,
        p_inviter_id: caller.user.id,
        p_role: role,
        p_dni: dni,
        p_phone: phone,
      })
    : await admin
        .from('memberships')
        .insert({ tenant_id: tenantId, user_id: userId, role, invited_by: caller.user.id })
  if (error?.code === 'P0403') return reply(409, { error: 'plan_limit' })
  if (error?.code === '23505') return reply(409, { error: 'member_exists' })
  if (error?.code === '42501') return reply(403, { error: 'No tienes permiso para invitar' })
  if (error?.code === '22023') return reply(400, { error: 'worker_data_invalid' })
  if (error) return reply(500, { error: 'No se pudo añadir a la persona al equipo' })

  return reply(200, { status })
})
