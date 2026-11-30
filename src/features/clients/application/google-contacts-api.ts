import { z } from 'zod'

import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

import { googleContact } from '../domain/google-contacts'

const errors: Record<string, string> = {
  forbidden: 'No tienes permiso para importar clientes en esta empresa.',
  google_blocked:
    'Google no ha permitido consultar los contactos. Comprueba el permiso de lectura.',
  google_busy: 'Google tiene demasiadas solicitudes. Espera un poco antes de reintentar.',
  no_client_types: 'Crea un tipo de cliente en Ajustes → Listas antes de importar.',
  selection_missing: 'Uno de los contactos ya no está disponible. Vuelve a seleccionarlos.',
  session_expired: 'La sesión de importación ha caducado. Vuelve a conectar con Google.',
  preview_changed: 'La selección o tus clientes han cambiado. Revisa una vista previa actualizada.',
  unauthorized: 'Tu sesión de Menos Líos ha caducado. Vuelve a iniciar sesión.',
  unavailable: 'No pudimos completar la operación. Comprueba el resultado antes de reintentar.',
}

export class GoogleContactsError extends Error {
  constructor(readonly code: string) {
    super(errors[code] ?? 'No se pudo acceder a Contactos de Google. Inténtalo de nuevo.')
  }
}

async function request<T>(
  tenantId: string,
  input: object,
  parser: z.ZodType<T>,
  signal?: AbortSignal,
): Promise<T> {
  const { data, error } = await createBrowserSupabaseClient().auth.getSession()
  if (error || !data.session?.access_token) throw new GoogleContactsError('unauthorized')
  const response = await fetch('/api/google-contacts/session', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${data.session.access_token}`,
    },
    body: JSON.stringify({ ...input, tenantId }),
    cache: 'no-store',
    // With no-referrer, same-origin mode sends Origin: null; the server checks Origin.
    mode: 'cors',
    redirect: 'error',
    signal: signal ?? null,
  })
  const body: unknown = await response.json()
  if (!response.ok) {
    const parsed = z.object({ error: z.string() }).safeParse(body)
    throw new GoogleContactsError(parsed.success ? parsed.data.error : '')
  }
  return parser.parse(body)
}

const pageSchema = z.object({ contacts: z.array(googleContact), nextPage: z.string().nullable() })
const previewSchema = z.object({
  snapshot: z.string(),
  rows: z.array(
    googleContact.extend({
      clientName: z.string(),
      status: z.enum(['ready', 'duplicate', 'missing_name']),
    }),
  ),
})

export const contactsStatus = (tenantId: string, signal?: AbortSignal) =>
  request(
    tenantId,
    { action: 'status' },
    z.object({ enabled: z.boolean(), connected: z.boolean() }),
    signal,
  )

export async function beginContacts(
  tenantId: string,
  returnTo: 'clients' | 'settings' = 'settings',
) {
  const { url: value } = await request(
    tenantId,
    { action: 'start', returnTo },
    z.object({ url: z.string() }),
  )
  const url = new URL(value)
  if (
    url.origin !== 'https://accounts.google.com' ||
    url.pathname !== '/o/oauth2/v2/auth' ||
    url.username ||
    url.password
  )
    throw new GoogleContactsError('')
  window.location.assign(url)
}

export const browseContacts = (tenantId: string, page?: string, signal?: AbortSignal) =>
  request(tenantId, { action: 'browse', page }, pageSchema, signal)

export const searchContacts = (tenantId: string, query: string, signal?: AbortSignal) =>
  request(tenantId, { action: 'search', query }, pageSchema, signal)

export const previewContacts = (tenantId: string, ids: readonly string[], signal?: AbortSignal) =>
  request(tenantId, { action: 'preview', ids }, previewSchema, signal)

export const importContacts = (tenantId: string, ids: readonly string[], snapshot: string) =>
  request(
    tenantId,
    { action: 'commit', ids, snapshot },
    z.object({ created: z.number().int().nonnegative() }),
  )

export const closeContacts = (tenantId: string) =>
  request(tenantId, { action: 'close' }, z.object({ closed: z.literal(true) }))
