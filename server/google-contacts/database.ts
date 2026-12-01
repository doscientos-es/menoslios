import { createClient } from '@supabase/supabase-js'

import type { GoogleContactsPreview } from '../../src/features/clients/domain/google-contacts'
import { fetchAllPages } from '../../src/shared/lib/supabase/fetch-all-pages'
import type { ContactsEnv } from './oauth'
import { contactsFetch } from './safe-fetch'

export function contactsDatabase(env: ContactsEnv, accessToken: string, fetcher: typeof fetch) {
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key) throw new Error('Missing Supabase configuration')
  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      headers: { Authorization: `Bearer ${accessToken}` },
      fetch: (input, init) => contactsFetch(fetcher, input, init),
    },
  })

  return {
    async user() {
      const { data, error } = await db.auth.getUser(accessToken)
      if (error && error.status !== 401 && error.status !== 403)
        throw new Error('Authentication unavailable')
      return error ? null : (data.user?.id ?? null)
    },
    async canImport(tenantId: string) {
      const results = await Promise.all([
        db.rpc('has_role', { target_tenant: tenantId, allowed: ['owner', 'admin'] }),
        db.rpc('tenant_can_write', { p_tenant: tenantId }),
        db.rpc('company_onboarding_allows_workspace', { p_tenant: tenantId }),
      ])
      if (results.some(({ error }) => error)) throw new Error('Authorization unavailable')
      return results.every(({ data }) => data === true)
    },
    async identifiers(tenantId: string) {
      return fetchAllPages<{ email: string; phone: string }>(
        (from, to) =>
          db
            .from('clients')
            .select('email,phone')
            .eq('tenant_id', tenantId)
            .order('id')
            .range(from, to),
        'No se pudieron comprobar los clientes.',
        { continueUntilEmpty: true },
      )
    },
    async defaultKind(tenantId: string) {
      const { data, error } = await db
        .from('client_types')
        .select('value')
        .eq('tenant_id', tenantId)
        .order('position')
        .order('id')
        .limit(1)
        .maybeSingle()
      if (error) throw new Error('No se pudo consultar el tipo de cliente.')
      return typeof data?.value === 'string' ? data.value : null
    },
    async write(tenantId: string, rows: GoogleContactsPreview, kind: string) {
      const draft = rows
        .filter((row) => row.status === 'ready')
        .map((row) => ({
          tenant_id: tenantId,
          name: row.clientName,
          kind,
          email: row.email,
          phone: row.phone,
          notes: row.company && row.name && row.company !== row.name ? `Contacto: ${row.name}` : '',
        }))
      if (!draft.length) return 0
      // Insert only, never an upsert. RLS and existing tenant access gates still apply at write time.
      const { error, data } = await db.from('clients').insert(draft).select('id')
      if (error || data?.length !== draft.length)
        throw new Error('No se pudo confirmar la importación.')
      return data.length
    },
  }
}
