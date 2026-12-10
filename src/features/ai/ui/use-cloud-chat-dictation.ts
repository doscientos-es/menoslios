import { useEffect, useRef, useState } from 'react'

import { transcribeChatDictation } from '../application/transcribe-chat-dictation'
import { maxChatAudioSeconds } from '../domain/chat-attachment-limits'

type Phase = 'idle' | 'intro' | 'opening' | 'listening' | 'finishing' | 'ready' | 'transcribing'
type Capture = {
  opening?: boolean
  uploadOnStop?: boolean
  media?: MediaStream
  recorder?: MediaRecorder
  deadline?: ReturnType<typeof setTimeout>
  ticker?: ReturnType<typeof setInterval>
  recording?: Blob
  request?: AbortController
}

function releaseMic(current: Capture) {
  clearTimeout(current.deadline)
  clearInterval(current.ticker)
  if (current.recorder) {
    current.recorder.onstop = null
    current.recorder.ondataavailable = null
    current.recorder.onerror = null
    if (current.recorder.state !== 'inactive') current.recorder.stop()
    delete current.recorder
  }
  current.media?.getTracks().forEach((track) => track.stop())
  delete current.media
}

function release(current: Capture) {
  releaseMic(current)
  delete current.recording
  current.request?.abort()
}

export function useCloudChatDictation({
  tenantId,
  visitId,
  onActiveChange,
  onTranscript,
  onRequest,
}: {
  tenantId: string
  visitId?: string
  onActiveChange: (active: boolean) => void
  onTranscript: (text: string) => void
  onRequest: () => void
}) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [seconds, setSeconds] = useState(0)
  const [notice, setNotice] = useState('')
  const capture = useRef<Capture | null>(null)

  useEffect(
    () => () => {
      if (capture.current) release(capture.current)
      capture.current = null
    },
    [],
  )

  function cancel() {
    if (capture.current) release(capture.current)
    capture.current = null
    setPhase('idle')
    onActiveChange(false)
  }

  function open() {
    if (capture.current) return
    capture.current = {}
    setSeconds(0)
    setNotice('')
    setPhase('intro')
    onActiveChange(true)
  }

  function fail(message: string) {
    cancel()
    setNotice(message)
  }

  async function start() {
    const current = capture.current
    if (!current || current.opening) return
    current.opening = true
    setPhase('opening')
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (capture.current !== current) {
        media.getTracks().forEach((track) => track.stop())
        return
      }
      current.media = media
      const recorder = new MediaRecorder(media)
      current.recorder = recorder
      const chunks: Blob[] = []
      recorder.ondataavailable = ({ data }) => {
        if (data.size) chunks.push(data)
      }
      recorder.onstop = () => {
        if (capture.current !== current) return
        current.recording = new Blob(chunks, { type: recorder.mimeType })
        releaseMic(current)
        if (!current.recording.size) {
          fail('No se ha grabado audio. Prueba otra vez o escribe el mensaje.')
          return
        }
        if (current.uploadOnStop) void transcribe()
        else setPhase('ready')
      }
      recorder.onerror = () => {
        if (capture.current === current)
          fail('No se pudo grabar. Comprueba el micrófono e inténtalo de nuevo.')
      }
      recorder.start()
      setPhase('listening')
      const startedAt = Date.now()
      current.ticker = setInterval(
        () => setSeconds(Math.floor((Date.now() - startedAt) / 1000)),
        250,
      )
      current.deadline = setTimeout(stop, maxChatAudioSeconds * 1000 - 400)
    } catch (cause) {
      if (capture.current !== current) return
      fail(
        cause instanceof DOMException && cause.name === 'NotAllowedError'
          ? 'Permite el micrófono en el navegador para grabar.'
          : 'No se pudo abrir el micrófono. Comprueba la entrada de sonido del dispositivo.',
      )
    }
  }

  function startDirect() {
    if (capture.current) return
    open()
    void start()
  }

  function stopAndTranscribe() {
    const current = capture.current
    if (current?.recorder?.state !== 'recording') return
    current.uploadOnStop = true
    stop()
  }

  function stop() {
    const current = capture.current
    if (current?.recorder?.state !== 'recording') return
    clearInterval(current.ticker)
    clearTimeout(current.deadline)
    setPhase('finishing')
    current.recorder.stop()
  }

  async function transcribe() {
    const current = capture.current
    if (!current?.recording || current.request) return
    const controller = new AbortController()
    current.request = controller
    setPhase('transcribing')
    try {
      const text = await transcribeChatDictation(
        current.recording,
        tenantId,
        // Includes WAV preparation, base64 encoding, session lookup, network and server work.
        AbortSignal.any([controller.signal, AbortSignal.timeout(45_000)]),
        onRequest,
        visitId,
      )
      if (capture.current !== current) return
      cancel()
      onTranscript(text)
    } catch (cause) {
      if (capture.current !== current) return
      setPhase('ready')
      setNotice(
        navigator.onLine === false
          ? 'Estás sin conexión. Conéctate y reintenta; conservamos la grabación.'
          : cause instanceof TypeError ||
              (cause instanceof DOMException && cause.name === 'TimeoutError')
            ? 'La conexión tarda más de lo esperado. Conservamos la grabación para que puedas reintentar.'
            : cause instanceof Error
              ? cause.message
              : 'No se pudo transcribir el audio. Conservamos la grabación para que puedas reintentar.',
      )
    } finally {
      if (current.request === controller) delete current.request
    }
  }

  return {
    phase,
    seconds,
    notice,
    open,
    startDirect,
    stopAndTranscribe,
    start,
    stop,
    transcribe,
    cancel,
    dismissNotice: () => setNotice(''),
  }
}
