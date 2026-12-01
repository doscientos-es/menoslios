import { createClient } from 'npm:@supabase/supabase-js@2'

import { inviteCorsHeaders } from '../_shared/invite-cors.ts'
import { handleRevokeMemberInvitation } from '../_shared/revoke-member-invitation.ts'

Deno.serve(async (request) => {
  const corsHeaders = inviteCorsHeaders(
    request,
    Deno.env.get('APP_URL'),
    Deno.env.get('INVITE_ALLOWED_ORIGINS'),
  )
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'method_not_allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anonKey || !serviceKey) {
    return new Response(JSON.stringify({ error: 'function_not_configured' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const authorization = request.headers.get('Authorization')
  if (!authorization) {
    return new Response(JSON.stringify({ error: 'unauthenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const caller = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
  })
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } })

  return handleRevokeMemberInvitation(
    request,
    {
      authenticate: async () => {
        const { data, error } = await caller.auth.getUser()
        if (error) throw error
        return data.user?.id ?? null
      },
      membershipRole: async (tenantId, userId) => {
        const { data, error } = await admin
          .from('memberships')
          .select('role')
          .eq('tenant_id', tenantId)
          .eq('user_id', userId)
          .maybeSingle()
        if (error) throw error
        return data?.role ?? null
      },
      hasMembership: async (tenantId, userId) => {
        const { data, error } = await admin
          .from('memberships')
          .select('user_id')
          .eq('tenant_id', tenantId)
          .eq('user_id', userId)
          .maybeSingle()
        if (error) throw error
        return Boolean(data)
      },
      membershipCount: async (userId) => {
        const { count, error } = await admin
          .from('memberships')
          .select('tenant_id', { count: 'exact', head: true })
          .eq('user_id', userId)
        if (error) throw error
        return count ?? 0
      },
      getAccount: async (userId) => {
        const { data, error } = await admin.auth.admin.getUserById(userId)
        if (error) throw error
        const user = data.user
        return user
          ? {
              invited_at: user.invited_at ?? null,
              email_confirmed_at: user.email_confirmed_at ?? null,
              last_sign_in_at: user.last_sign_in_at ?? null,
            }
          : null
      },
      deleteAccount: async (userId) => {
        const { error } = await admin.auth.admin.deleteUser(userId)
        return !error
      },
    },
    corsHeaders,
  )
})
