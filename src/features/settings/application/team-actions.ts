import { queryOptions } from '@tanstack/react-query'

import { roleFromMembership, type Role } from '@/features/auth'
import type { CalendarColor } from '@/shared/domain/calendar-color'
import { isValidContactEmail } from '@/shared/domain/contact-validation'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { fetchAllPages } from '@/shared/lib/supabase/fetch-all-pages'

import { validWorkerDocumentId, validWorkerPhone } from '../domain/worker-personal-data'

export type TeamMember = {
  userId: string
  email: string
  fullName: string
  role: Role
  calendarColor?: string | null
}

export const teamQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ['team', tenantId],
    queryFn: async (): Promise<TeamMember[]> => {
      const db = createBrowserSupabaseClient()
      const data = await fetchAllPages<{
        user_id: string
        role: string
        calendar_color: string | null
        profiles:
          | { email: string; full_name: string }
          | { email: string; full_name: string }[]
          | null
      }>(
        (from, to) =>
          db
            .from('memberships')
            .select('user_id, role, calendar_color, profiles(email, full_name)')
            .eq('tenant_id', tenantId)
            .order('created_at', { ascending: true })
            .order('user_id')
            .range(from, to),
        'No se pudo cargar el equipo.',
        { continueUntilEmpty: true },
      )
      return data.flatMap((row) => {
        const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles
        const role = roleFromMembership(row.role)
        if (!profile || !role) return []
        return [
          {
            userId: row.user_id,
            email: profile.email,
            fullName: profile.full_name,
            role,
            calendarColor: row.calendar_color ?? null,
          },
        ]
      })
    },
  })

type MembershipEmailRow = {
  profiles: { email: string } | { email: string }[] | null
}

/** Full, fresh membership set for import confirmation (also includes non-listable role labels). */
export async function loadTeamMembershipEmails(tenantId: string): Promise<string[]> {
  const db = createBrowserSupabaseClient()
  const members = await fetchAllPages<MembershipEmailRow>(
    (from, to) =>
      db
        .from('memberships')
        .select('profiles(email)')
        .eq('tenant_id', tenantId)
        .order('user_id')
        .range(from, to),
    'No se pudo comprobar el equipo.',
  )
  return members.map(({ profiles }) => {
    const profile = Array.isArray(profiles) ? profiles[0] : profiles
    const email = profile?.email?.trim()
    if (!email) throw new Error('No se pudieron comprobar todos los correos del equipo.')
    return email
  })
}

export type TeamResult = { ok: true; status?: 'invited' | 'added' } | { ok: false; message: string }

export const pendingTeamActivationsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ['pending-team-activations', tenantId],
    queryFn: async (): Promise<string[]> => {
      const db = createBrowserSupabaseClient()
      const rows = await fetchAllPages<{ user_id: string }>(
        (from, to) =>
          db
            .rpc('pending_team_activations', { p_tenant_id: tenantId })
            .order('user_id')
            .range(from, to),
        'No se pudieron cargar las invitaciones pendientes.',
        { continueUntilEmpty: true },
      )
      return rows.map((row) => row.user_id)
    },
  })

export async function revokePendingInvitation(
  tenantId: string,
  userId: string,
): Promise<TeamResult> {
  const { data, error } = await createBrowserSupabaseClient().functions.invoke<{
    status?: string
  }>('revoke-member-invitation', { body: { tenantId, userId } })
  if (!error && data?.status === 'revoked') return { ok: true }

  const context = error?.context
  if (context instanceof Response) {
    if (context.status === 401)
      return { ok: false, message: 'Tu sesión ha caducado. Inicia sesión de nuevo.' }
    if (context.status === 403)
      return { ok: false, message: 'No tienes permiso para revocar esta invitación.' }
    if (context.status === 404) return { ok: false, message: 'La invitación ya no está pendiente.' }
    if (context.status === 409) {
      const body: unknown = await context.json().catch(() => null)
      const reason = body && typeof body === 'object' && 'error' in body ? body.error : null
      if (reason === 'invitation_not_pending')
        return { ok: false, message: 'La cuenta ya se activó. No se ha cambiado su acceso.' }
      if (reason === 'multiple_memberships')
        return {
          ok: false,
          message: 'La cuenta tiene invitaciones en otra empresa; no se ha revocado ninguna.',
        }
    }
  }
  return { ok: false, message: 'No se pudo revocar la invitación. Inténtalo de nuevo.' }
}

export async function setMemberCalendarColor(
  tenantId: string,
  userId: string,
  color: CalendarColor | null,
): Promise<TeamResult> {
  const { error } = await createBrowserSupabaseClient().rpc('set_member_calendar_color', {
    p_tenant_id: tenantId,
    p_user_id: userId,
    p_color: color,
  })
  return error
    ? {
        ok: false,
        message: 'No se pudo guardar el color. Comprueba tus permisos e inténtalo de nuevo.',
      }
    : { ok: true }
}

async function inviteErrorMessage(context: unknown): Promise<string> {
  const fallback = 'No se pudo invitar. Inténtalo de nuevo.'
  if (!(context instanceof Response)) return fallback
  if (context.status === 401) return 'Tu sesión ha caducado. Inicia sesión de nuevo.'
  if (context.status === 403) return 'No tienes permiso para invitar a esta persona.'
  // invite-member answers 502 only when the invitation email could not be sent.
  if (context.status === 502)
    return 'No se pudo enviar el correo de invitación. Revisa que la dirección exista.'
  if (context.status === 400 || context.status === 409) {
    const body: unknown = await context.json().catch(() => null)
    const code = body && typeof body === 'object' && 'error' in body ? body.error : null
    if (context.status === 400) {
      return code === 'worker_data_invalid'
        ? 'Revisa el documento identificativo y el teléfono de la persona.'
        : 'Revisa el correo y el rol de la persona.'
    }
    if (code === 'plan_limit') return 'Has alcanzado el límite de personas de tu plan.'
    if (code === 'member_exists')
      return 'La persona ya pertenece al equipo. Edita sus datos en su ficha.'
  }
  return fallback
}

export async function inviteMember(input: {
  tenantId: string
  email: string
  role: Role
  fullName: string
  dni?: string
  phone?: string
}): Promise<TeamResult> {
  if (!input.email.trim() || !isValidContactEmail(input.email))
    return { ok: false, message: 'Revisa el correo y el rol de la persona.' }
  // The DNI is optional (Excel/CSV import), but when sent it must be valid.
  if (
    (input.dni !== undefined && !validWorkerDocumentId(input.dni)) ||
    !validWorkerPhone(input.phone ?? '')
  )
    return { ok: false, message: 'Revisa el documento identificativo y el teléfono de la persona.' }
  const { data, error } = await createBrowserSupabaseClient().functions.invoke<{
    status?: 'invited' | 'added'
  }>('invite-member', { body: input })
  if (error)
    return {
      ok: false,
      message:
        // No HTTP response: offline, timed out or blocked by the browser (CORS, e.g. a local
        // copy of the app whose address the function does not allow). It may have been sent.
        error.name === 'FunctionsFetchError'
          ? 'No se pudo conectar con el servicio de invitaciones. Revisa tu conexión; si usas una copia local de la app, su dirección puede no estar autorizada. Comprueba el equipo antes de reintentar.'
          : await inviteErrorMessage(error.context),
    }
  if (data?.status === 'invited' || data?.status === 'added')
    return { ok: true, status: data.status }
  return {
    ok: false,
    message: 'No se pudo confirmar la invitación. Revisa el equipo antes de reintentar.',
  }
}

export async function changeMemberRole(
  tenantId: string,
  userId: string,
  role: Role,
): Promise<TeamResult> {
  const { count, error } = await createBrowserSupabaseClient()
    .from('memberships')
    .update({ role }, { count: 'exact' })
    .eq('tenant_id', tenantId)
    .eq('user_id', userId)
  return error || count !== 1
    ? {
        ok: false,
        message: 'No se pudo cambiar el rol. Actualiza el equipo y revisa tus permisos.',
      }
    : { ok: true }
}

export async function removeMember(tenantId: string, userId: string): Promise<TeamResult> {
  const { count, error } = await createBrowserSupabaseClient()
    .from('memberships')
    .delete({ count: 'exact' })
    .eq('tenant_id', tenantId)
    .eq('user_id', userId)
  return error || count !== 1
    ? {
        ok: false,
        message: 'No se pudo quitar a la persona. Actualiza el equipo y revisa tus permisos.',
      }
    : { ok: true }
}
