const reopenKey = 'menoslios:lia:reopen'
const reopenForMs = 60_000

/** Keep only the intent to open Lía, never a draft, prompt, or conversation. */
export function rememberChatOpen(
  storage: Pick<Storage, 'setItem'>,
  scope: string,
  pathname: string,
  now = Date.now(),
) {
  storage.setItem(reopenKey, JSON.stringify({ scope, pathname, expiresAt: now + reopenForMs }))
}

export function consumeChatOpen(
  storage: Pick<Storage, 'getItem' | 'removeItem'>,
  scope: string,
  pathname: string,
  now = Date.now(),
) {
  const saved = storage.getItem(reopenKey)
  if (!saved) return false
  storage.removeItem(reopenKey)
  const target = JSON.parse(saved) as {
    scope?: unknown
    pathname?: unknown
    expiresAt?: unknown
  } | null
  return (
    target?.scope === scope &&
    target.pathname === pathname &&
    typeof target.expiresAt === 'number' &&
    now < target.expiresAt
  )
}
