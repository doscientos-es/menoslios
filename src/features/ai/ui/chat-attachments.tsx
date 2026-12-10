import { AttachmentPrimitive, ComposerPrimitive, useAui, useAuiState } from '@assistant-ui/react'
import {
  Button,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@doscientos/ui'
import { Camera, Image, Microphone, Paperclip, Stop, Waveform, X } from '@phosphor-icons/react'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

import { prepareChatAudio, prepareChatImage } from '../application/prepare-chat-attachment'
import { maxChatAudioSeconds, maxChatImages } from '../domain/chat-attachment-limits'
import { ChatCamera } from './chat-camera'
import { ChatDictation } from './chat-dictation'
import { cloudDictationAvailable } from './chat-dictation-speech'
import { useChatDictation } from './use-chat-dictation'
import { useCloudChatDictation } from './use-cloud-chat-dictation'

const imageTypes = 'image/jpeg,image/png,image/webp'
const attachmentActionClass = 'min-h-11 gap-2.5 px-2.5 py-2 md:min-h-10'
const recordingTime = maxChatAudioSeconds * 1000 - 400

type Recording = {
  media?: MediaStream
  recorder?: MediaRecorder
  deadline?: ReturnType<typeof setTimeout>
  ticker?: ReturnType<typeof setInterval>
}

function releaseRecording(recording: Recording) {
  clearTimeout(recording.deadline)
  clearInterval(recording.ticker)
  if (recording.recorder) {
    recording.recorder.onstop = null
    recording.recorder.ondataavailable = null
    recording.recorder.onerror = null
    if (recording.recorder.state !== 'inactive') recording.recorder.stop()
  }
  recording.media?.getTracks().forEach((track) => track.stop())
}

function AttachmentPreview() {
  const type = useAuiState((state) => state.attachment.contentType)
  const file = useAuiState((state) => state.attachment.file)
  const [preview, setPreview] = useState('')
  const image = type === 'image/jpeg'
  const label = image ? 'Foto' : 'Audio'

  useEffect(() => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') setPreview(reader.result)
    }
    reader.readAsDataURL(file)
    return () => {
      reader.onload = null
      if (reader.readyState === FileReader.LOADING) reader.abort()
    }
  }, [file])

  return (
    <AttachmentPrimitive.Root className="bg-muted flex min-w-0 items-center gap-2 rounded-lg px-2 py-1">
      {image && preview ? (
        <img src={preview} alt="Vista previa de la foto" className="size-9 rounded object-cover" />
      ) : !image && preview ? (
        // oxlint-disable-next-line jsx-a11y/media-has-caption
        <audio
          controls
          preload="metadata"
          src={preview}
          aria-label="Escuchar audio antes de enviar"
          className="h-9 w-40 max-w-full"
        />
      ) : image ? (
        <Image aria-hidden="true" className="size-4" />
      ) : (
        <Microphone aria-hidden="true" className="size-4" />
      )}
      <AttachmentPrimitive.Remove
        aria-label={`Quitar ${label.toLowerCase()}`}
        title={`Quitar ${label.toLowerCase()}`}
        className="hover:bg-background focus-visible:ring-ring flex size-9 shrink-0 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none"
      >
        <X aria-hidden="true" className="size-4" />
      </AttachmentPrimitive.Remove>
    </AttachmentPrimitive.Root>
  )
}

export function ChatAttachments({
  tenantId,
  busy,
  onProcessingChange,
  onDictationChange,
  onTranscript,
  onCloudRequest,
  action,
}: {
  tenantId: string
  busy: boolean
  onProcessingChange: (processing: boolean) => void
  onDictationChange: (active: boolean) => void
  onTranscript: (text: string) => void
  onCloudRequest: () => void
  action?: ReactNode
}) {
  const aui = useAui()
  const dictation = useChatDictation({ onActiveChange: onDictationChange, onTranscript })
  const cloud = useCloudChatDictation({
    tenantId,
    onActiveChange: onDictationChange,
    onTranscript,
    onRequest: onCloudRequest,
  })
  const count = useAuiState((state) => state.composer.attachments.length)
  const [audioAllowed, setAudioAllowed] = useState(false)
  const [dictationAllowed, setDictationAllowed] = useState<boolean | null>(null)
  const [processing, setProcessing] = useState(false)
  const [recording, setRecording] = useState<'idle' | 'starting' | 'active'>('idle')
  const [seconds, setSeconds] = useState(0)
  const [error, setError] = useState('')
  const imageInput = useRef<HTMLInputElement>(null)
  const [cameraOpen, setCameraOpen] = useState(false)
  const audioInput = useRef<HTMLInputElement>(null)
  const locked = useRef(false)
  const capture = useRef<Recording | null>(null)
  const mounted = useRef(true)
  const canRecord = typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
  const canDictateInCloud = cloudDictationAvailable(canRecord, dictationAllowed)

  useEffect(() => {
    mounted.current = true
    const abort = new AbortController()
    void (async () => {
      try {
        const { data } = await createBrowserSupabaseClient().auth.getSession()
        if (abort.signal.aborted) return
        if (!data.session) {
          setAudioAllowed(false)
          setDictationAllowed(false)
          return
        }
        const response = await fetch('/api/ai_chat', {
          headers: { Authorization: `Bearer ${data.session.access_token}` },
          signal: abort.signal,
        })
        if (!response.ok) {
          if (!abort.signal.aborted) {
            setAudioAllowed(false)
            if (response.status === 401 || response.status === 403) setDictationAllowed(false)
          }
          return
        }
        const result = (await response.json()) as {
          audioAllowed?: boolean
          dictationAllowed?: boolean
        }
        if (abort.signal.aborted) return
        setAudioAllowed(result.audioAllowed === true)
        setDictationAllowed(result.dictationAllowed === true)
      } catch {
        if (!abort.signal.aborted) setAudioAllowed(false)
      }
    })()
    return () => {
      mounted.current = false
      abort.abort()
      const current = capture.current
      capture.current = null
      if (current) releaseRecording(current)
      onProcessingChange(false)
    }
  }, [onProcessingChange])

  const setWorking = (value: boolean) => {
    locked.current = value
    if (mounted.current) {
      setProcessing(value)
      onProcessingChange(value)
    }
  }

  const addFiles = async (files: Blob[], kind: 'image' | 'audio') => {
    if (locked.current || !files.length) return
    setWorking(true)
    setError('')
    try {
      const mime = kind === 'image' ? 'image/jpeg' : 'audio/wav'
      const currentCount = aui.composer
        .getState()
        .attachments.filter((item) => item.contentType === mime).length
      if (currentCount + files.length > (kind === 'image' ? maxChatImages : 1))
        throw new Error(
          kind === 'image'
            ? `Puedes adjuntar hasta ${maxChatImages} fotos.`
            : 'Quita el audio adjunto antes de añadir otro.',
        )

      const prepared: File[] = []
      for (const file of files) {
        prepared.push(
          kind === 'image' ? await prepareChatImage(file) : await prepareChatAudio(file),
        )
        if (!mounted.current) return
      }
      for (const file of prepared) await aui.composer.addAttachment(file)
    } catch (cause) {
      if (mounted.current)
        setError(cause instanceof Error ? cause.message : 'No se pudo preparar el adjunto.')
    } finally {
      setWorking(false)
    }
  }

  const cancelRecording = () => {
    const current = capture.current
    capture.current = null
    if (current) releaseRecording(current)
    setRecording('idle')
    setWorking(false)
  }

  const startRecording = async () => {
    if (locked.current || busy || !canRecord) return
    if (aui.composer.getState().attachments.some((item) => item.contentType === 'audio/wav')) {
      setError('Quita el audio adjunto antes de grabar otro.')
      return
    }
    const current: Recording = {}
    capture.current = current
    setSeconds(0)
    setRecording('starting')
    setWorking(true)
    setError('')
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true })
      current.media = media
      if (capture.current !== current) {
        releaseRecording(current)
        return
      }
      const recorder = new MediaRecorder(media)
      current.recorder = recorder
      const chunks: Blob[] = []
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data)
      }
      recorder.onstop = () => {
        if (capture.current !== current) return
        cancelRecording()
        void addFiles([new Blob(chunks, { type: recorder.mimeType })], 'audio')
      }
      recorder.onerror = () => {
        if (capture.current !== current) return
        cancelRecording()
        setError('No se pudo grabar. Puedes escribir el mensaje o adjuntar un audio.')
      }
      recorder.start()
      setRecording('active')
      const startedAt = Date.now()
      current.ticker = setInterval(
        () => setSeconds(Math.floor((Date.now() - startedAt) / 1000)),
        250,
      )
      current.deadline = setTimeout(() => {
        if (recorder.state === 'recording') recorder.stop()
      }, recordingTime)
    } catch (cause) {
      if (capture.current !== current) return
      cancelRecording()
      setError(
        cause instanceof DOMException && cause.name === 'NotAllowedError'
          ? 'Permite el micrófono en el navegador para grabar o escribe el mensaje.'
          : 'No se pudo abrir el micrófono. Puedes escribir el mensaje o adjuntar un audio.',
      )
    }
  }

  function pick(input: HTMLInputElement, kind: 'audio' | 'image') {
    const files = Array.from(input.files ?? [])
    input.value = ''
    if (!busy) void addFiles(files, kind)
  }

  function openCloudDictation() {
    if (busy || processing || !canDictateInCloud || !navigator.onLine) return
    if (dictation.phase !== 'idle') dictation.cancel()
    dictation.dismissNotice()
    cloud.startDirect()
  }

  if (cloud.phase !== 'idle') return <ChatDictation mode="cloud" dictation={cloud} direct />
  if (dictation.phase !== 'idle')
    return (
      <ChatDictation
        dictation={dictation}
        onCloudFallback={canDictateInCloud ? openCloudDictation : undefined}
      />
    )

  return (
    <div className="space-y-1">
      {count > 0 ? (
        <div className="flex min-w-0 flex-wrap gap-1.5" aria-label="Adjuntos de este mensaje">
          <ComposerPrimitive.Attachments>
            {() => <AttachmentPreview />}
          </ComposerPrimitive.Attachments>
        </div>
      ) : null}
      <input
        ref={imageInput}
        type="file"
        accept={imageTypes}
        multiple
        hidden
        onChange={(event) => pick(event.target, 'image')}
      />
      {cameraOpen ? (
        <ChatCamera
          onClose={() => setCameraOpen(false)}
          onChooseFiles={() => {
            imageInput.current?.click()
            setCameraOpen(false)
          }}
          onPhoto={(photo) => {
            setCameraOpen(false)
            if (!busy) void addFiles([photo], 'image')
          }}
        />
      ) : null}
      {audioAllowed ? (
        <input
          ref={audioInput}
          type="file"
          accept="audio/*"
          hidden
          onChange={(event) => pick(event.target, 'audio')}
        />
      ) : null}
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        {recording === 'idle' ? (
          <>
            <DropdownMenuTrigger>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="min-h-11 min-w-11"
                aria-label="Adjuntar"
                isDisabled={busy || processing}
              >
                <Paperclip aria-hidden="true" className="size-5" />
              </Button>
              <DropdownMenuContent
                placement="top start"
                offset={8}
                className="w-56 max-w-[calc(100vw-2rem)] min-w-0 p-1.5"
                aria-label="Adjuntos de Lía"
              >
                <DropdownMenuItem
                  className={attachmentActionClass}
                  textValue="Elegir fotos"
                  onAction={() => imageInput.current?.click()}
                >
                  <Image aria-hidden="true" className="size-4 shrink-0" />
                  <span>Elegir fotos</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  className={attachmentActionClass}
                  textValue="Hacer una foto"
                  onAction={() => setCameraOpen(true)}
                >
                  <Camera aria-hidden="true" className="size-4 shrink-0" />
                  <span>Hacer una foto</span>
                </DropdownMenuItem>
                {audioAllowed ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className={attachmentActionClass}
                      textValue="Adjuntar audio"
                      onAction={() => audioInput.current?.click()}
                    >
                      <Waveform aria-hidden="true" className="size-4 shrink-0" />
                      <span>Adjuntar audio</span>
                    </DropdownMenuItem>
                    {canRecord ? (
                      <DropdownMenuItem
                        className={attachmentActionClass}
                        textValue="Grabar nota de voz"
                        onAction={() => void startRecording()}
                      >
                        <Microphone aria-hidden="true" className="size-4 shrink-0" />
                        <span>Grabar nota de voz</span>
                      </DropdownMenuItem>
                    ) : null}
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenuTrigger>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="min-h-11 min-w-11"
              aria-label="Dictar mensaje"
              isDisabled={busy || processing}
              onPress={() => {
                cloud.dismissNotice()
                void dictation.start(() => {
                  if (!canDictateInCloud || !navigator.onLine) return false
                  dictation.cancel()
                  cloud.startDirect()
                  return true
                })
              }}
            >
              <Microphone aria-hidden="true" className="size-5" />
            </Button>
            {processing ? (
              <output className="text-muted-foreground text-xs">Preparando adjunto…</output>
            ) : null}
          </>
        ) : (
          <>
            <output className="text-destructive flex-1 text-sm" aria-live="polite">
              {recording === 'starting' ? 'Abriendo micrófono…' : 'Grabando…'}
            </output>
            {recording === 'active' ? (
              <>
                <span
                  className="text-muted-foreground text-xs tabular-nums"
                  aria-label="Tiempo de grabación"
                >
                  0:{String(seconds).padStart(2, '0')} / 0:{maxChatAudioSeconds}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="min-h-11 min-w-11"
                  aria-label="Terminar grabación"
                  onPress={() => {
                    const recorder = capture.current?.recorder
                    if (recorder?.state === 'recording') recorder.stop()
                  }}
                >
                  <Stop aria-hidden="true" weight="fill" className="size-4" />
                </Button>
              </>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="min-h-11 min-w-11"
              aria-label="Cancelar grabación"
              onPress={cancelRecording}
            >
              <X aria-hidden="true" className="size-4" />
            </Button>
          </>
        )}
        {action ? <div className="ml-auto shrink-0">{action}</div> : null}
      </div>
      {dictation.notice || cloud.notice ? (
        <div className="text-muted-foreground flex flex-wrap items-center gap-2 pl-2 text-sm">
          <output className="min-w-40 flex-1">{dictation.notice || cloud.notice}</output>
          {canDictateInCloud ? (
            <Button
              type="button"
              className="min-h-11"
              variant="outline"
              isDisabled={busy || processing}
              onPress={openCloudDictation}
            >
              Dictar con IA
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="min-h-11 min-w-11"
            aria-label="Cerrar aviso de dictado"
            onPress={() => {
              dictation.dismissNotice()
              cloud.dismissNotice()
            }}
          >
            <X aria-hidden="true" className="size-4" />
          </Button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive px-1 text-xs">
          {error}
        </p>
      ) : null}
    </div>
  )
}
