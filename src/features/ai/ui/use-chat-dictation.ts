import { useEffect, useRef, useState } from 'react'

import {
  browserDictation,
  localRecognizer,
  localSpeechOptions,
  splitDictation,
  type DictationRecognition,
} from './chat-dictation-speech'

type Phase = 'idle' | 'opening' | 'download' | 'installing' | 'ready' | 'listening' | 'finishing'
type Speech = ReturnType<typeof splitDictation>
type Attempt = {
  recognition: DictationRecognition
  speech: Speech
  timer?: ReturnType<typeof setTimeout>
}
const emptySpeech: Speech = { confirmed: '', provisional: '' }

function release(attempt: Attempt) {
  clearTimeout(attempt.timer)
  const recognition = attempt.recognition
  recognition.onstart = null
  recognition.onresult = null
  recognition.onend = null
  recognition.onerror = null
  try {
    recognition.abort()
  } catch {
    // The browser may have already closed the microphone.
  }
}

export function useChatDictation({
  onActiveChange,
  onTranscript,
}: {
  onActiveChange(active: boolean): void
  onTranscript(text: string): void
}) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [speech, setSpeech] = useState<Speech>(emptySpeech)
  const [notice, setNotice] = useState('')
  const live = useRef<Attempt | null>(null)
  const generation = useRef(0)

  useEffect(
    () => () => {
      generation.current++
      if (live.current) release(live.current)
      live.current = null
    },
    [],
  )

  function reset() {
    generation.current++
    if (live.current) release(live.current)
    live.current = null
    setSpeech(emptySpeech)
    setPhase('idle')
    onActiveChange(false)
  }

  function finish(attempt: Attempt, problem?: string) {
    if (live.current !== attempt) return
    const text = [attempt.speech.confirmed, attempt.speech.provisional].filter(Boolean).join(' ')
    reset()
    setNotice(problem || (text ? '' : 'No se ha oído nada. Prueba otra vez o escribe el mensaje.'))
    if (text) onTranscript(text)
  }

  function stop() {
    const attempt = live.current
    if (!attempt) return
    setPhase('finishing')
    clearTimeout(attempt.timer)
    attempt.timer = setTimeout(() => finish(attempt), 1800)
    try {
      attempt.recognition.stop()
    } catch {
      finish(attempt)
    }
  }

  async function start() {
    const Recognition = browserDictation()
    const token = ++generation.current
    setNotice('')
    setSpeech(emptySpeech)
    setPhase('opening')
    onActiveChange(true)
    try {
      if (!Recognition) throw new Error('unavailable')
      const recognition = localRecognizer(Recognition)
      if (!recognition) throw new Error('unavailable')
      const available = await Recognition.available(localSpeechOptions)
      if (token !== generation.current) return
      if ((available === 'downloadable' || available === 'downloading') && Recognition.install) {
        setPhase('download')
        return
      }
      if (available !== 'available') throw new Error('unavailable')
      const attempt: Attempt = { recognition, speech: emptySpeech }
      live.current = attempt
      attempt.timer = setTimeout(
        () => finish(attempt, 'El micrófono no se ha abierto. Revisa el permiso del navegador.'),
        20_000,
      )
      recognition.onstart = () => {
        if (live.current !== attempt) return
        setPhase('listening')
        clearTimeout(attempt.timer)
        attempt.timer = setTimeout(stop, 120_000)
      }
      recognition.onresult = ({ results }) => {
        if (live.current !== attempt) return
        attempt.speech = splitDictation(results)
        setSpeech(attempt.speech)
      }
      recognition.onend = () => finish(attempt)
      recognition.onerror = ({ error }) => {
        const problem =
          error === 'not-allowed' || error === 'service-not-allowed'
            ? 'Permite el micrófono en el navegador para dictar.'
            : error === 'no-speech'
              ? 'No se ha oído nada. Prueba otra vez o escribe el mensaje.'
              : 'El dictado se ha interrumpido. Puedes seguir escribiendo.'
        finish(attempt, problem)
      }
      recognition.start()
    } catch (error) {
      if (token !== generation.current) return
      reset()
      setNotice(
        error instanceof Error && error.message === 'unavailable'
          ? 'Este navegador no ofrece dictado local en español. Puedes escribir o usar el dictado del teclado.'
          : 'No se pudo abrir el dictado. Revisa el permiso del micrófono.',
      )
    }
  }

  async function download() {
    const token = ++generation.current
    setPhase('installing')
    try {
      const installed = await browserDictation()?.install?.(localSpeechOptions)
      if (token !== generation.current) return
      if (!installed) throw new Error('unavailable')
      setPhase('ready')
    } catch {
      if (token !== generation.current) return
      reset()
      setNotice('No se pudo descargar el idioma. Puedes reintentar o escribir el mensaje.')
    }
  }

  return {
    phase,
    speech,
    notice,
    start,
    stop,
    download,
    cancel: reset,
    dismissNotice: () => setNotice(''),
  }
}
