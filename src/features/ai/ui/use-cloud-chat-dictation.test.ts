import type * as React from 'react'
import { afterEach, expect, it, vi } from 'vitest'

const { transcribe } = vi.hoisted(() => ({ transcribe: vi.fn() }))

vi.mock('react', async (original) => ({
  ...(await original<typeof React>()),
  useEffect: vi.fn(),
  useRef: (current: unknown) => ({ current }),
  useState: (value: unknown) => [value, vi.fn()],
}))
vi.mock('../application/transcribe-chat-dictation', () => ({ transcribeChatDictation: transcribe }))

import { useCloudChatDictation } from './use-cloud-chat-dictation'

function Fixture() {
  const closeMic = vi.fn()
  const onTranscript = vi.fn()
  const onActiveChange = vi.fn()

  class Recorder {
    state = 'inactive'
    mimeType = 'audio/webm'
    ondataavailable: ((event: { data: Blob }) => void) | null = null
    onstop: (() => void) | null = null
    start() {
      this.state = 'recording'
    }
    stop() {
      this.state = 'inactive'
      this.ondataavailable?.({ data: new Blob(['fixture']) })
      this.onstop?.()
    }
  }

  vi.stubGlobal('MediaRecorder', Recorder)
  const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop: closeMic }] }))
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia }, onLine: true })
  transcribe.mockResolvedValue('Texto listo para revisar')

  return {
    closeMic,
    onTranscript,
    getUserMedia,
    voice: useCloudChatDictation({
      tenantId: 'company-test',
      onActiveChange,
      onTranscript,
      onRequest: vi.fn(),
    }),
  }
}

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

it('starts directly and transcribes exactly once only on explicit finish', async () => {
  const { voice, closeMic, onTranscript, getUserMedia } = Fixture()
  voice.startDirect()
  expect(getUserMedia).toHaveBeenCalledOnce()
  await Promise.resolve()
  expect(transcribe).not.toHaveBeenCalled()
  voice.stopAndTranscribe()
  voice.stopAndTranscribe()
  await vi.waitFor(() => expect(onTranscript).toHaveBeenCalledWith('Texto listo para revisar'))
  expect(transcribe).toHaveBeenCalledOnce()
  expect(closeMic).toHaveBeenCalledOnce()
})

it('does not send audio on cancel or on reaching the limit', async () => {
  vi.useFakeTimers()
  try {
    const { voice, closeMic } = Fixture()
    voice.startDirect()
    await Promise.resolve()
    vi.advanceTimersByTime(60_000)
    expect(closeMic).toHaveBeenCalledOnce()
    expect(transcribe).not.toHaveBeenCalled()
    voice.cancel()
    expect(transcribe).not.toHaveBeenCalled()
  } finally {
    vi.useRealTimers()
  }
})

it('keeps the recording available to retry after a temporary transcription failure', async () => {
  transcribe.mockRejectedValueOnce(new Error('La conexión tarda más de lo esperado.'))
  transcribe.mockResolvedValueOnce('Texto recuperado')
  const { voice, onTranscript, getUserMedia } = Fixture()
  voice.startDirect()
  await Promise.resolve()
  voice.stopAndTranscribe()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(transcribe).toHaveBeenCalledOnce()
  await voice.transcribe()
  await vi.waitFor(() => expect(onTranscript).toHaveBeenCalledWith('Texto recuperado'))
  expect(getUserMedia).toHaveBeenCalledOnce()
  expect(transcribe).toHaveBeenCalledTimes(2)
})
