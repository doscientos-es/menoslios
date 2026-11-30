import { Button } from '@doscientos/ui'
import { Check, Microphone, X } from '@phosphor-icons/react'
import { useEffect, useRef, type KeyboardEvent } from 'react'

import type { useChatDictation } from './use-chat-dictation'

import './chat-dictation.css'

export function ChatDictation({ dictation }: { dictation: ReturnType<typeof useChatDictation> }) {
  const { phase, speech } = dictation
  const listening = phase === 'listening'
  const finishing = phase === 'finishing'
  const hasSpeech = !!(speech.confirmed || speech.provisional)
  const viewport = useRef<HTMLDivElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    cancel.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    const element = viewport.current
    if (element) element.scrollTop = element.scrollHeight
  }, [speech])

  const label = listening
    ? 'Escuchando'
    : finishing
      ? 'Terminando dictado'
      : phase === 'installing'
        ? 'Descargando el idioma'
        : phase === 'ready' || phase === 'download'
          ? 'Dictado en español'
          : 'Abriendo micrófono'

  function cancelWithEscape(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    dictation.cancel()
  }

  return (
    <section
      aria-label="Dictado"
      data-phase={phase}
      data-hearing={(listening && dictation.hearing) || undefined}
      data-listening={listening || undefined}
      className="ai-dictation relative isolate overflow-hidden rounded-xl px-3 pt-3 pb-1 sm:px-4"
    >
      <div className="text-foreground flex items-center gap-2 text-sm font-medium">
        <Microphone aria-hidden="true" className="text-primary size-4" />
        <output>{label}</output>
        <span aria-hidden="true" className="ai-dictation-indicator ml-auto">
          <i />
          <i />
          <i />
        </span>
      </div>
      <div
        ref={viewport}
        className="my-2 max-h-36 min-h-20 overflow-y-auto py-2 text-lg leading-snug font-medium wrap-break-word sm:text-xl"
        data-dictation-transcript=""
      >
        {hasSpeech ? (
          <p aria-live="off">
            {speech.confirmed ? (
              <span className={speech.provisional ? 'text-muted-foreground' : 'text-foreground'}>
                {speech.confirmed}
              </span>
            ) : null}
            {speech.provisional ? (
              <>
                {speech.confirmed ? ' ' : null}
                <span className="text-foreground ai-dictation-current">{speech.provisional}</span>
              </>
            ) : null}
          </p>
        ) : (
          <p className="text-muted-foreground text-base font-normal">
            {listening
              ? dictation.hint || 'Habla cuando quieras.'
              : phase === 'download' || phase === 'installing'
                ? 'Configura el dictado en español la primera vez. La voz se procesa en tu dispositivo.'
                : phase === 'ready'
                  ? 'Ya puedes hablar y revisar el texto antes de enviarlo.'
                  : phase === 'opening'
                    ? 'Espera a que el micrófono esté listo.'
                    : null}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          ref={cancel}
          type="button"
          variant="ghost"
          className="min-h-11"
          onPress={dictation.cancel}
          onKeyDown={cancelWithEscape}
        >
          <X aria-hidden="true" className="size-4" /> Cancelar
        </Button>
        {listening || finishing ? (
          <Button
            type="button"
            className="min-h-11"
            isDisabled={finishing}
            onPress={dictation.stop}
            onKeyDown={cancelWithEscape}
          >
            <Check aria-hidden="true" className="size-4" /> Terminar
          </Button>
        ) : phase === 'download' ? (
          <Button
            type="button"
            className="min-h-11"
            onPress={() => void dictation.download()}
            onKeyDown={cancelWithEscape}
          >
            Descargar español
          </Button>
        ) : phase === 'ready' ? (
          <Button
            type="button"
            className="min-h-11"
            onPress={() => void dictation.start()}
            onKeyDown={cancelWithEscape}
          >
            Empezar a dictar
          </Button>
        ) : null}
      </div>
    </section>
  )
}
