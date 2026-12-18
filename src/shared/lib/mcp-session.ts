import { createClient, type Session } from '@supabase/supabase-js'

import { validConsentHandle } from '../domain/mcp-consent'

const pending = 'ml.mcp.google'
let verified: { handle: string; session: Session } | undefined
// Only the PKCE verifier survives the redirect. Never persist the delegated session.
function isolated() {
  const url = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key) throw Error('Missing configuration')
  return createClient(url, key, {
    auth: {
      flowType: 'pkce',
      storageKey: 'ml-mcp',
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: true,
      storage: {
        getItem: (key) => (key.endsWith('-code-verifier') ? sessionStorage.getItem(key) : null),
        setItem: (key, value) => {
          if (key.endsWith('-code-verifier')) sessionStorage.setItem(key, value)
        },
        removeItem: (key) => sessionStorage.removeItem(key),
      },
    },
  })
}
export async function beginMcpGoogle(handle: string) {
  sessionStorage.removeItem('abaco.google-auth.pending')
  sessionStorage.setItem(pending, handle)
  const { error } = await isolated().auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin + '/acceso-google' },
  })
  if (error) {
    sessionStorage.removeItem(pending)
    throw error
  }
}
export async function finishMcpGoogle(code: string) {
  const handle = sessionStorage.getItem(pending)
  sessionStorage.removeItem(pending)
  if (!handle || !validConsentHandle(handle)) throw Error('Missing consent')
  const { data, error } = await isolated().auth.exchangeCodeForSession(code)
  if (error || !data.session) throw Error('Google')
  verified = { handle, session: data.session }
  return '/conexion-chatgpt?handle=' + encodeURIComponent(handle)
}
export function googleSession(handle: string) {
  return verified?.handle === handle ? verified.session : null
}
export function clearMcpSession() {
  verified = undefined
  sessionStorage.removeItem(pending)
}
export async function passwordSession(email: string, password: string) {
  const { data } = await isolated().auth.signInWithPassword({ email, password })
  return data.session
}
