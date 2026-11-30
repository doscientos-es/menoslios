import type { UIMessage } from 'ai'
import { expect, it } from 'vitest'

import { applyChatTranscripts, chatTranscriptSchema } from './chat-transcript'

it('reuses the transcript without mutating the user message, text or photos', () => {
  const typed = { type: 'text', text: 'Mi texto exacto' } as const
  const photo = {
    type: 'file',
    mediaType: 'image/jpeg',
    url: 'data:image/jpeg;base64,YQ==',
  } as const
  const recording = {
    type: 'file',
    mediaType: 'audio/wav',
    url: 'data:audio/wav;base64,Yg==',
  } as const
  const messages: UIMessage[] = [
    { id: 'not-yet', role: 'user', parts: [recording] },
    { id: 'asst', role: 'assistant', parts: [typed] },
    { id: 'voice', role: 'user', parts: [typed, recording, photo] },
  ]
  const res = applyChatTranscripts(messages, new Map([['voice', 'Reparar equipo']]))
  expect(res[0]).toBe(messages[0])
  expect(res[1]).toBe(messages[1])
  expect(res[2]?.parts).toEqual([
    typed,
    { type: 'text', text: '[Nota de voz transcrita]\nReparar equipo' },
    photo,
  ])
  expect(messages[2]?.parts).toEqual([typed, recording, photo])
  expect(
    chatTranscriptSchema.safeParse({ messageId: 'voice', text: ' '.repeat(1201) }).success,
  ).toBe(false)
})
