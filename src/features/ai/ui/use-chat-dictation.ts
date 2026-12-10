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
  heardSound: boolean
  emptyTimer?: ReturnType<typeof setTimeout>
  timer?: ReturnType<typeof setTimeout>
}
const emptySpeech: Speech = { confirmed: '', provisional: '' }
const noInput =
  'No se detecta voz. Comprueba el micrófono seleccionado o usa el dictado del teclado.'
const noWords =
  'El dictado local no ha escrito nada. Puedes reintentar o usar el dictado del teclado.'

function release(attempt: Attempt) {
  clearTimeout(attempt.timer)
  clearTimeout(attempt.emptyTimer)
  const recognition = attempt.recognition
  recognition.onstart = null
  recognition.onsoundstart = null
  recognition.onsoundend = null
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
  const [hint, setHint] = useState('')
  const [hearing, setHearing] = useState(false)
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
    setHint('')
    setHearing(false)
    setPhase('idle')
    onActiveChange(false)
  }

  function finish(attempt: Attempt, problem?: string) {
    if (live.current !== attempt) return
    const text = [attempt.speech.confirmed, attempt.speech.provisional].filter(Boolean).join(' ')
    reset()
    setNotice(problem || (text ? '' : attempt.heardSound ? noWords : noInput))
    if (text) onTranscript(text)
  }

  function stop() {
    const attempt = live.current
    if (!attempt) return
    setPhase('finishing')
    setHearing(false)
    clearTimeout(attempt.emptyTimer)
    setHint('')
    clearTimeout(attempt.timer)
    attempt.timer = setTimeout(() => finish(attempt), 1800)
    try {
      attempt.recognition.stop()
    } catch {
      finish(attempt)
    }
  }

  async function start(onUnavailable?: () => boolean) {
    const Recognition = browserDictation()
    const token = ++generation.current
    setNotice('')
    setHint('')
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
        if (onUnavailable?.()) return
        setPhase('download')
        return
      }
      if (available !== 'available') throw new Error('unavailable')
      const attempt: Attempt = { recognition, speech: emptySpeech, heardSound: false }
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
        attempt.emptyTimer = setTimeout(() => {
          if (live.current === attempt) setHint(attempt.heardSound ? noWords : noInput)
        }, 10_000)
      }
      recognition.onsoundstart = () => {
        if (live.current !== attempt) return
        attempt.heardSound = true
        setHearing(true)
        setHint((previous) => (previous === noInput ? noWords : previous))
      }
      recognition.onsoundend = () => {
        if (live.current === attempt) setHearing(false)
      }
      recognition.onresult = ({ results }) => {
        if (live.current !== attempt) return
        attempt.speech = splitDictation(results)
        if (attempt.speech.confirmed || attempt.speech.provisional) {
          clearTimeout(attempt.emptyTimer)
          setHint('')
        }
        setSpeech(attempt.speech)
      }
      recognition.onend = () => finish(attempt)
      recognition.onerror = ({ error }) => {
        if (live.current !== attempt) return
        if (
          error === 'language-not-supported' &&
          !attempt.speech.confirmed &&
          !attempt.speech.provisional &&
          onUnavailable?.()
        )
          return
        const problem =
          error === 'not-allowed' || error === 'service-not-allowed'
            ? 'Permite el micrófono en el navegador para dictar.'
            : error === 'audio-capture'
              ? 'No se pudo capturar el micrófono. Comprueba que esté conectado y vuelve a probar.'
              : error === 'no-speech'
                ? attempt.heardSound
                  ? noWords
                  : noInput
                : 'El dictado se ha interrumpido. Puedes seguir escribiendo.'
        finish(attempt, problem)
      }
      recognition.start()
    } catch (error) {
      if (token !== generation.current) return
      reset()
      const micError =
        error instanceof DOMException &&
        ['NotAllowedError', 'NotFoundError', 'NotReadableError'].includes(error.name)
      if (!micError && onUnavailable?.()) return
      setNotice(
        error instanceof Error && error.message === 'unavailable'
          ? 'El micrófono o la grabación no están disponibles en este navegador. Comprueba los permisos o usa el dictado del teclado.'
          : error instanceof DOMException && error.name === 'NotAllowedError'
            ? 'Permite el micrófono en el navegador para dictar.'
            : error instanceof DOMException && error.name === 'NotFoundError'
              ? 'No se ha encontrado ningún micrófono. Comprueba la entrada de sonido del dispositivo.'
              : 'No se pudo abrir el dictado. Comprueba el micrófono o usa el dictado del teclado.',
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
    hint,
    hearing,
    start,
    stop,
    download,
    cancel: reset,
    dismissNotice: () => setNotice(''),
  }
}
