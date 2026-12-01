import { expect, it } from 'vitest'

import { consumeChatOpen, rememberChatOpen } from './chat-open-recovery'

function storage() {
  const values = new Map<string, string>()
  return {
    setItem: (key: string, value: string) => values.set(key, value),
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => values.delete(key),
  }
}

it('restores only the intention to open Lía once, in the same workspace and page', () => {
  const tab = storage()
  rememberChatOpen(tab, 'company:owner', '/', 0)
  expect(consumeChatOpen(tab, 'company:owner', '/', 1)).toBe(true)
  expect(consumeChatOpen(tab, 'company:owner', '/', 2)).toBe(false)
})

it.each([
  ['another:owner', '/', 1],
  ['company:another', '/', 1],
  ['company:owner', '/clientes', 1],
  ['company:owner', '/', 60_001],
] as const)(
  'does not open from another scope, path, or stale attempt (%s %s %s)',
  (scope, path, now) => {
    const tab = storage()
    rememberChatOpen(tab, 'company:owner', '/', 0)
    expect(consumeChatOpen(tab, scope, path, now)).toBe(false)
    expect(consumeChatOpen(tab, 'company:owner', '/', 2)).toBe(false)
  },
)
