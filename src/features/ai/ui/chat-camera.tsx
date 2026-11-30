import {
  Button,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from '@doscientos/ui'
import { ArrowCounterClockwise, Camera, Image } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'

import { maxChatImageDimension } from '../domain/chat-attachment-limits'

function chatCameraError(cause: unknown) {
  const name = cause instanceof Error ? cause.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'La cámara está bloqueada. Permite su uso en este sitio y vuelve a intentarlo.'
  if (name === 'NotFoundError') return 'No se ha encontrado ninguna cámara conectada.'
  if (name === 'NotReadableError' || name === 'AbortError')
    return 'No se pudo abrir la cámara. Cierra otras apps que puedan estar usándola y reintenta.'
  return 'No se pudo abrir la cámara. Puedes elegir una foto de tu dispositivo.'
}

function canvasPhoto(video: HTMLVideoElement): Promise<Blob | null> {
  const { videoWidth, videoHeight } = video
  if (!videoWidth || !videoHeight || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA)
    return Promise.resolve(null)

  const canvas = document.createElement('canvas')
  const scale = Math.min(1, maxChatImageDimension / Math.max(videoWidth, videoHeight))
  canvas.width = Math.max(1, Math.round(videoWidth * scale))
  canvas.height = Math.max(1, Math.round(videoHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) return Promise.resolve(null)
  context.drawImage(video, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
}

type CameraView =
  | { kind: 'opening' }
  | { kind: 'live'; stream: MediaStream }
  | { kind: 'photo'; blob: Blob; url: string }
  | { kind: 'error'; message: string; retry: boolean }

type CameraProps = {
  onClose: () => void
  onChooseFiles: () => void
  onPhoto: (photo: Blob) => void
}

export function ChatCamera({ onClose, onChooseFiles, onPhoto }: CameraProps) {
  const [attempt, setAttempt] = useState(0)
  const [view, setView] = useState<CameraView>(() =>
    typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function'
      ? { kind: 'opening' }
      : {
          kind: 'error',
          message: 'Este navegador no permite abrir la cámara aquí. Puedes elegir una foto.',
          retry: false,
        },
  )
  const [hasFrame, setHasFrame] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const shot = useRef<symbol | null>(null)
  const previewUrl = useRef('')
  const releaseCamera = useRef<() => void>(() => {})

  useEffect(() => {
    let disposed = false
    if (!navigator.mediaDevices?.getUserMedia) return

    let tracks: MediaStreamTrack[] = []
    let streamFailed = false
    function onEnded() {
      if (disposed || streamFailed) return
      streamFailed = true
      shot.current = null
      setCapturing(false)
      release()
      setView({
        kind: 'error',
        message: 'La cámara se ha desconectado. Vuelve a conectarla o elige una foto.',
        retry: true,
      })
    }
    function release() {
      for (const track of tracks) {
        track.removeEventListener('ended', onEnded)
        track.stop()
      }
      tracks = []
    }

    releaseCamera.current = release
    void (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
        })
        tracks = stream.getTracks()
        if (disposed) {
          release()
          return
        }
        const videoTracks = stream.getVideoTracks()
        if (!videoTracks.some((track) => track.readyState === 'live')) {
          onEnded()
          return
        }
        for (const track of videoTracks) track.addEventListener('ended', onEnded)
        setView({ kind: 'live', stream })
      } catch (cause) {
        if (!disposed) setView({ kind: 'error', message: chatCameraError(cause), retry: true })
      }
    })()

    return () => {
      disposed = true
      shot.current = null
      release()
    }
  }, [attempt])

  useEffect(() => {
    const element = videoRef.current
    if (view.kind !== 'live' || !element) return
    element.srcObject = view.stream
    return () => {
      element.srcObject = null
    }
  }, [view])

  useEffect(() => {
    if (view.kind === 'photo') confirmRef.current?.focus()
  }, [view.kind])

  useEffect(
    () => () => {
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
    },
    [],
  )

  function retry() {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
    previewUrl.current = ''
    setHasFrame(false)
    setView({ kind: 'opening' })
    setAttempt((current) => current + 1)
  }

  async function takePhoto() {
    if (!videoRef.current || shot.current) return
    const current = Symbol()
    shot.current = current
    setCapturing(true)
    try {
      const photo = await canvasPhoto(videoRef.current)
      if (shot.current !== current) return
      if (!photo) throw new Error('missing frame')
      previewUrl.current = URL.createObjectURL(photo)
      releaseCamera.current()
      setView({ kind: 'photo', blob: photo, url: previewUrl.current })
    } catch {
      if (shot.current !== current) return
      releaseCamera.current()
      setView({
        kind: 'error',
        message: 'No se ha podido tomar la foto. Inténtalo de nuevo.',
        retry: true,
      })
    } finally {
      if (shot.current === current) {
        shot.current = null
        setCapturing(false)
      }
    }
  }

  return (
    <DialogRoot
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="app-dialog max-h-[90dvh] w-full overflow-y-auto">
        <DialogHeader className="pr-9">
          <DialogTitle>{view.kind === 'photo' ? 'Revisa la foto' : 'Hacer una foto'}</DialogTitle>
          <DialogDescription>
            {view.kind === 'photo'
              ? 'Puedes repetirla o añadirla al mensaje.'
              : 'La cámara solo se usa para tomar la foto.'}
          </DialogDescription>
        </DialogHeader>
        {view.kind === 'error' ? (
          <p role="alert" className="text-destructive py-2 text-sm">
            {view.message}
          </p>
        ) : (
          <div className="bg-muted relative grid h-[min(42dvh,21rem)] place-items-center overflow-hidden rounded-xl">
            {(view.kind === 'opening' || (view.kind === 'live' && !hasFrame)) && (
              <output className="text-muted-foreground absolute px-4 text-center text-sm">
                Abriendo la cámara… Si el navegador lo pide, permite el acceso.
              </output>
            )}
            {view.kind === 'live' && (
              // The silent viewfinder is purely visual; no audio track is requested.
              <video
                ref={videoRef}
                aria-hidden="true"
                autoPlay
                playsInline
                muted
                onLoadedData={() => setHasFrame(true)}
                className="h-full min-h-0 w-full object-contain"
              />
            )}
            {view.kind === 'photo' && (
              <img
                src={view.url}
                alt="Vista previa de la captura"
                className="h-full min-h-0 w-full object-contain"
              />
            )}
          </div>
        )}
        <DialogFooter className="border-border border-t pt-4">
          {view.kind === 'photo' ? (
            <>
              <Button type="button" variant="outline" className="min-h-11" onPress={retry}>
                <ArrowCounterClockwise aria-hidden="true" /> Repetir
              </Button>
              <Button
                type="button"
                ref={confirmRef}
                className="min-h-11"
                onPress={() => onPhoto(view.blob)}
              >
                Adjuntar foto
              </Button>
            </>
          ) : view.kind === 'error' ? (
            <>
              <Button type="button" variant="outline" className="min-h-11" onPress={onChooseFiles}>
                <Image aria-hidden="true" /> Elegir fotos
              </Button>
              {view.retry && (
                <Button type="button" className="min-h-11" onPress={retry}>
                  Reintentar
                </Button>
              )}
            </>
          ) : (
            <>
              <Button type="button" variant="outline" className="min-h-11" onPress={onClose}>
                Cancelar
              </Button>
              <Button
                type="button"
                className="min-h-11"
                isDisabled={!hasFrame || capturing}
                onPress={() => void takePhoto()}
              >
                <Camera aria-hidden="true" /> Tomar foto
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  )
}
