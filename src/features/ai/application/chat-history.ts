import type { UIMessage } from 'ai'
import { z } from 'zod'

const keyPrefix = 'menoslios:lia-history:v1:'
const lifetimeMs = 14 * 24 * 60 * 60 * 1000
const maxMessages = 40
const maxTextLength = 6_000
const maxStorageLength = 50_000
const attachmentNotice = '[Los adjuntos no se conservan después de recargar.]'

const historyMessageSchema = z.object({
  id: z.string().min(1).max(200),
  role: z.enum(['user', 'assistant']),
  text: z.string().min(1).max(maxTextLength),
})
const historySchema = z.object({
  version: z.literal(1),
  scope: z.string().min(1).max(200),
  updatedAt: z.number().int().nonnegative(),
  messages: z.array(historyMessageSchema).max(maxMessages),
})

type HistoryStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
type StoredMessage = z.infer<typeof historyMessageSchema>

function historyKey(scope: string) {
  return `${keyPrefix}${encodeURIComponent(scope)}`
}

function browserStorage(): HistoryStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

function safeMessages(messages: readonly UIMessage[]): StoredMessage[] {
  return messages.flatMap((message) => {
    if (message.role !== 'user' && message.role !== 'assistant') return []
    const text = message.parts
      .flatMap((part) => (part.type === 'text' ? [part.text] : []))
      .join('\n')
      .slice(0, maxTextLength)
    const hasAttachment =
      message.role === 'user' && message.parts.some((part) => part.type === 'file')
    const notice = hasAttachment ? attachmentNotice : ''
    const availableTextLength = maxTextLength - notice.length - (text && notice ? 2 : 0)
    const content = [text.slice(0, availableTextLength), notice].filter(Boolean).join('\n\n')
    if (!content) return []
    const id = message.id.slice(0, 200)
    return id ? [{ id, role: message.role, text: content }] : []
  })
}

function uiMessages(messages: StoredMessage[]): UIMessage[] {
  return messages.map(({ id, role, text }) => ({
    id,
    role,
    parts: [{ type: 'text', text }],
  }))
}

export function readChatHistory(
  scope: string,
  storage = browserStorage(),
  now = Date.now(),
): UIMessage[] {
  if (!storage || !scope || scope.length > 200) return []
  const key = historyKey(scope)
  try {
    const raw = storage.getItem(key)
    if (!raw || raw.length > maxStorageLength) return []
    const result = historySchema.safeParse(JSON.parse(raw))
    if (!result.success || result.data.scope !== scope) return []
    const age = now - result.data.updatedAt
    if (age < 0 || age >= lifetimeMs) {
      storage.removeItem(key)
      return []
    }
    return uiMessages(result.data.messages)
  } catch {
    return []
  }
}

export function persistChatHistory(
  scope: string,
  messages: readonly UIMessage[],
  storage = browserStorage(),
  now = Date.now(),
): void {
  if (!storage || !scope || scope.length > 200) return
  const key = historyKey(scope)
  try {
    const safe = safeMessages(messages).slice(-maxMessages)
    while (safe.length) {
      const value = JSON.stringify({ version: 1, scope, updatedAt: now, messages: safe })
      if (value.length <= maxStorageLength) {
        storage.setItem(key, value)
        return
      }
      safe.shift()
    }
    storage.removeItem(key)
  } catch {
    // Local persistence is optional; the live chat remains available.
  }
}

export function clearChatHistory(scope: string, storage = browserStorage()): void {
  if (!storage || !scope || scope.length > 200) return
  try {
    storage.removeItem(historyKey(scope))
  } catch {
    // Local persistence is optional; the live chat remains available.
  }
}
