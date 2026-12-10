import { Button } from '@doscientos/ui'
import { Check, Microphone, X } from '@phosphor-icons/react'
import { useEffect, useRef, type KeyboardEvent } from 'react'

import { maxChatAudioSeconds } from '../domain/chat-attachment-limits'
import type { useChatDictation } from './use-chat-dictation'
import type { useCloudChatDictation } from './use-cloud-chat-dictation'

import './chat-dictation.css'

type Props =
  | {
      dictation: ReturnType<typeof useChatDictation>
      mode?: 'local'
      onCloudFallback?: (() => void) | undefined
    }
  | {
      mode: 'cloud'
      dictation: ReturnType<typeof useCloudChatDictation>
      visitReport?: boolean
      direct?: boolean
    }

const cloudCopy = {
  idle: '',
  intro:
    'El audio solo se enviará a la IA si pulsas Transcribir. Usa una solicitud de IA, aparte de enviar el mensaje.',
  opening: 'Permite el micrófono si el navegador lo pide.',
  listening: `Habla cuando quieras. Puedes grabar hasta ${maxChatAudioSeconds} segundos y después revisar el texto.`,
  finishing: 'Preparando el audio…',
  ready: 'Transcribe la grabación para revisar el texto. No se enviará ningún mensaje al chat.',
  transcribing: 'Espera a que Lía convierta el audio en texto.',
}

export function ChatDictation(props: Props) {
  const { dictation } = props
  const local = props.mode === 'cloud' ? null : props.dictation
  const cloud = props.mode === 'cloud' ? props.dictation : null
  const { phase } = dictation
  const direct = props.mode === 'cloud' && props.direct
  const listening = phase === 'listening'
  const finishing = phase === 'finishing'
  const speech = local?.speech
  const hasSpeech = !!(speech?.confirmed || speech?.provisional)
  const viewport = useRef<HTMLDivElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    cancel.current?.focus({ preventScroll: true })
  }, [props.mode])

  useEffect(() => {
    const element = viewport.current
    if (element) element.scrollTop = element.scrollHeight
  }, [speech])

  const label = listening
    ? 'Escuchando'
    : phase === 'transcribing'
      ? 'Transcribiendo'
      : finishing
        ? 'Terminando dictado'
        : phase === 'installing'
          ? 'Descargando el idioma'
          : phase === 'ready' || phase === 'download' || phase === 'intro'
            ? cloud
              ? 'Dictado con IA'
              : 'Dictado en español'
            : 'Abriendo micrófono'

  const description = cloud
    ? direct && cloud.phase === 'listening'
      ? 'Al terminar y transcribir, el audio se envía al proveedor de IA y cuenta como una solicitud.'
      : props.mode === 'cloud' && props.visitReport
        ? cloud.phase === 'intro'
          ? 'El audio solo se enviará al proveedor de IA si pulsas Transcribir. Cuenta como una solicitud.'
          : cloud.phase === 'ready'
            ? 'Transcribe y revisa el texto antes de generar la propuesta. No se guardará el parte.'
            : cloudCopy[cloud.phase]
        : cloudCopy[cloud.phase]
    : listening
      ? local?.hint || 'Habla cuando quieras.'
      : phase === 'download' || phase === 'installing'
        ? 'Configura el dictado en español la primera vez. La voz se procesa en tu dispositivo.'
        : phase === 'ready'
          ? 'Ya puedes hablar y revisar el texto antes de enviarlo.'
          : phase === 'opening'
            ? 'Espera a que el micrófono esté listo.'
            : null

  const notice = cloud?.notice || local?.notice

  const primary =
    listening || finishing
      ? {
          label: direct ? 'Terminar y transcribir' : 'Terminar',
          run: (direct && cloud?.stopAndTranscribe) || dictation.stop,
        }
      : cloud?.phase === 'intro'
        ? { label: 'Empezar a dictar', run: cloud.start }
        : cloud?.phase === 'ready'
          ? { label: notice ? 'Reintentar' : 'Transcribir', run: cloud.transcribe }
          : local?.phase === 'download'
            ? { label: 'Descargar español', run: local.download }
            : local?.phase === 'ready'
              ? { label: 'Empezar a dictar', run: () => local.start() }
              : null

  function cancelWithEscape(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    dictation.cancel()
  }

  return (
    <section
      aria-label={cloud ? 'Dictado con IA' : 'Dictado'}
      data-phase={phase}
      data-hearing={(listening && (local?.hearing || !!cloud)) || undefined}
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
        {cloud && listening ? (
          <span className="text-muted-foreground text-xs tabular-nums">
            0:{String(cloud.seconds).padStart(2, '0')} / 0:{maxChatAudioSeconds}
          </span>
        ) : null}
      </div>
      <div
        ref={viewport}
        className="my-2 max-h-36 min-h-20 overflow-y-auto py-2 text-lg leading-snug font-medium wrap-break-word sm:text-xl"
        data-dictation-transcript=""
      >
        {hasSpeech && speech ? (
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
          <p
            aria-live={notice ? 'assertive' : undefined}
            className={
              notice
                ? 'text-destructive text-base font-normal'
                : 'text-muted-foreground text-base font-normal'
            }
          >
            {notice || description}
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
        {props.mode !== 'cloud' &&
        (phase === 'download' || (listening && local?.hint)) &&
        props.onCloudFallback ? (
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onPress={props.onCloudFallback}
            onKeyDown={cancelWithEscape}
          >
            Dictar con IA
          </Button>
        ) : null}
        {primary ? (
          <Button
            type="button"
            className="min-h-11"
            isDisabled={finishing}
            onPress={primary.run}
            onKeyDown={cancelWithEscape}
          >
            {listening || finishing || cloud?.phase === 'ready' ? (
              <Check aria-hidden="true" className="size-4" />
            ) : null}
            {primary.label}
          </Button>
        ) : null}
      </div>
    </section>
  )
}
