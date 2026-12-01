import type { UIMessage } from 'ai'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { clearChatHistory, persistChatHistory, readChatHistory } from './chat-history'

const scope = 'tenant-a:user-a'
const now = 1_000_000_000

function storage() {
  const values = new Map<string, string>()
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('Lía chat history', () => {
  it('restores text for the same company and user after reload', () => {
    const local = storage()
    const messages: UIMessage[] = [
      { id: 'user-1', role: 'user', parts: [{ type: 'text', text: 'Prepara un presupuesto' }] },
      { id: 'assistant-1', role: 'assistant', parts: [{ type: 'text', text: 'Claro.' }] },
    ]
    persistChatHistory(scope, messages, local, now)

    expect(readChatHistory(scope, local, now + 100)).toEqual(messages)
    expect(readChatHistory('tenant-b:user-a', local, now + 100)).toEqual([])
    expect(readChatHistory('tenant-a:user-b', local, now + 100)).toEqual([])
  })

  it('stores no attachment payloads or tool calls, so reloading cannot replay an action', () => {
    const local = storage()
    const messages = [
      {
        id: 'user-photo',
        role: 'user',
        parts: [
          { type: 'text', text: 'Revisa esta instalación' },
          { type: 'file', mediaType: 'image/jpeg', url: 'data:image/jpeg;base64,private-image' },
        ],
      },
      {
        id: 'proposal',
        role: 'assistant',
        parts: [
          {
            type: 'tool-proponer_presupuesto',
            toolCallId: 'must-not-run-again',
            state: 'output-available',
            input: { title: 'Presupuesto privado' },
            output: { saved: true },
          },
        ],
      },
    ] as unknown as UIMessage[]

    persistChatHistory(scope, messages, local, now)
    const raw = [...local.values.values()][0] ?? ''
    const restored = readChatHistory(scope, local, now + 100)

    expect(raw).not.toContain('private-image')
    expect(raw).not.toContain('must-not-run-again')
    expect(raw).not.toContain('Presupuesto privado')
    expect(restored).toHaveLength(1)
    expect(restored[0]?.parts).toEqual([
      {
        type: 'text',
        text: 'Revisa esta instalación\n\n[Los adjuntos no se conservan después de recargar.]',
      },
    ])
  })

  it('expires old history and supports clearing the current user history', () => {
    const local = storage()
    const messages: UIMessage[] = [
      { id: 'user-1', role: 'user', parts: [{ type: 'text', text: 'Hola' }] },
    ]
    persistChatHistory(scope, messages, local, now)

    expect(readChatHistory(scope, local, now + 14 * 24 * 60 * 60 * 1000)).toEqual([])
    persistChatHistory(scope, messages, local, now)
    clearChatHistory(scope, local)
    expect(readChatHistory(scope, local, now + 100)).toEqual([])
  })

  it('ignores malformed data and keeps working when browser storage throws', () => {
    const local = storage()
    persistChatHistory(scope, [], local, now)
    expect(readChatHistory(scope, local, now)).toEqual([])
    local.setItem('menoslios:lia-history:v1:tenant-a%3Auser-a', '{')
    expect(readChatHistory(scope, local, now)).toEqual([])

    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => {
          throw new Error('storage blocked')
        },
      },
    })
    expect(readChatHistory(scope)).toEqual([])
  })
})
