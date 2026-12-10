import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
} from '@doscientos/ui'
import { SparkleIcon } from '@phosphor-icons/react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'

import {
  requestVisitReportSuggestion,
  useAiVisitReportAccess,
  visitReportDetailLimit,
  visitReportPhotoLimit,
  visitReportSourceLimit,
  visitReportSuggestionLimit,
  VisitReportVoice,
  type VisitReportSuggestion,
} from '@/features/ai'
import { browserOnline } from '@/shared/lib/use-browser-online'
import { TextareaField, TextField } from '@/shared/ui/form'

import { stageVisitReportPhotos } from '../application/stage-visit-report-photos'
import { photoExtension } from '../application/visit-photo-actions'
import type { VisitReportData } from '../application/visit-report-actions'
import { appendVisitReportSuggestion } from '../domain/visit-report-ai-draft'
import { VisitReportAiPhotos, type ReportPhoto } from './visit-report-ai-photos'

const fields = [
  ['workDone', 'Trabajo realizado', visitReportSuggestionLimit, 'Qué has hecho'],
  ['duration', 'Tiempo empleado', visitReportDetailLimit, 'Sin indicar'],
  ['materials', 'Material utilizado', visitReportDetailLimit, 'Sin indicar'],
  ['incidents', 'Incidencias observadas', visitReportSuggestionLimit, 'Opcional'],
  ['nextActions', 'Siguientes pasos', visitReportSuggestionLimit, 'Opcional'],
] as const

export function VisitReportAiDraft({
  tenantId,
  visitId,
  userId,
  online,
  editable,
  hasConfirmedReport,
  incomingMcpProposal,
  data,
  onApply,
}: {
  tenantId: string
  visitId: string
  userId: string
  online: boolean
  editable: boolean
  hasConfirmedReport: boolean
  incomingMcpProposal?: VisitReportSuggestion | undefined
  data: VisitReportData
  onApply: (next: VisitReportData) => void
}) {
  const access = useAiVisitReportAccess(
    tenantId,
    visitId,
    userId,
    online && editable && hasConfirmedReport,
    Boolean(incomingMcpProposal),
  )
  const available = online && hasConfirmedReport && access.data === true
  const [open, setOpen] = useState(Boolean(incomingMcpProposal))
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false)
  const [fromChatGpt, setFromChatGpt] = useState(Boolean(incomingMcpProposal))
  const [source, setSource] = useState('')
  const [photos, setPhotos] = useState<ReportPhoto[]>([])
  const [proposal, setProposal] = useState<VisitReportSuggestion | null>(
    incomingMcpProposal ?? null,
  )
  const [phase, setPhase] = useState<'idle' | 'generating' | 'applying'>('idle')
  const [dictating, setDictating] = useState(false)
  const [error, setError] = useState('')
  const [announcement, setAnnouncement] = useState('')
  const controller = useRef<AbortController | null>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const reviewHeading = useRef<HTMLHeadingElement>(null)
  const photoUrls = useRef(new Set<string>())
  const currentReportAccess = available && access.isFetchedAfterMount && !access.isError
  const canApply = editable && (!fromChatGpt || currentReportAccess)
  const latest = useRef({ data, canApply, onApply })
  const panelId = useId()
  const hasProposal = proposal !== null
  const combined = proposal ? appendVisitReportSuggestion(data, proposal) : null
  const busy = phase !== 'idle'
  const sourceTooLong = source.length > visitReportSourceLimit

  useLayoutEffect(() => {
    latest.current = { data, canApply, onApply }
  }, [data, canApply, onApply])

  useEffect(() => {
    const urls = photoUrls.current
    return () => {
      controller.current?.abort()
      for (const url of urls) URL.revokeObjectURL(url)
      urls.clear()
    }
  }, [])
  useEffect(() => {
    if (hasProposal) reviewHeading.current?.focus({ preventScroll: true })
  }, [hasProposal])

  function dropPhoto(id: string) {
    const photo = photos.find((item) => item.id === id)
    if (!photo) return
    URL.revokeObjectURL(photo.url)
    photoUrls.current.delete(photo.url)
    setPhotos(photos.filter((item) => item.id !== id))
    setError('')
  }

  function choosePhotos(files: File[]) {
    if (!editable || busy) return
    if (files.length + photos.length > visitReportPhotoLimit) {
      setError('Elige hasta dos fotos para la propuesta.')
      return
    }
    try {
      files.forEach(photoExtension)
      const additions = files.map((file) => {
        const url = URL.createObjectURL(file)
        photoUrls.current.add(url)
        return { id: crypto.randomUUID(), file, url }
      })
      setPhotos([...photos, ...additions])
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudieron leer las fotos.')
    }
  }

  function collapse() {
    controller.current?.abort()
    controller.current = null
    for (const url of photoUrls.current) URL.revokeObjectURL(url)
    photoUrls.current.clear()
    setPhase('idle')
    setDictating(false)
    setOpen(false)
    setSource('')
    setPhotos([])
    setError('')
    setProposal(null)
    setFromChatGpt(false)
    toggle.current?.focus()
  }

  async function prepare() {
    if (
      !available ||
      !browserOnline() ||
      !editable ||
      dictating ||
      sourceTooLong ||
      (!source.trim() && !photos.length) ||
      controller.current
    )
      return
    const request = new AbortController()
    controller.current = request
    setPhase('generating')
    setError('')
    try {
      const result = await requestVisitReportSuggestion(
        tenantId,
        visitId,
        source,
        request.signal,
        photos.map(({ file }) => file),
      )
      if (request.signal.aborted) return
      setProposal(result)
    } catch (cause) {
      if (!request.signal.aborted)
        setError(cause instanceof Error ? cause.message : 'No se pudo preparar la propuesta.')
    } finally {
      if (controller.current === request) {
        controller.current = null
        setPhase('idle')
      }
    }
  }

  async function apply(suggestion: VisitReportSuggestion, attachPhotos: boolean) {
    if (!canApply || (fromChatGpt && !browserOnline()) || controller.current) return
    const selected = attachPhotos ? photos.map(({ file }) => file) : []
    const before = appendVisitReportSuggestion(data, suggestion)
    if (!before.withinLimit || (!before.changed && !selected.length)) return
    const request = new AbortController()
    controller.current = request
    setPhase('applying')
    setError('')
    try {
      if (selected.length)
        await stageVisitReportPhotos(userId, tenantId, visitId, selected, request.signal)
      if (request.signal.aborted) return
      const current = latest.current
      const result = appendVisitReportSuggestion(current.data, suggestion)
      if (!current.canApply || !result.withinLimit) {
        if (selected.length) {
          for (const url of photoUrls.current) URL.revokeObjectURL(url)
          photoUrls.current.clear()
          setPhotos([])
        }
        setError(
          selected.length
            ? 'Las fotos están en el dispositivo. Revisa los cambios del parte antes de volver a añadir el texto.'
            : 'Revisa los cambios del parte antes de volver a añadir el texto.',
        )
        return
      }
      if (result.changed)
        current.onApply({ ...current.data, notes: result.notes, next_actions: result.nextActions })
      setAnnouncement(
        selected.length
          ? 'Borrador listo para revisar. Las fotos están en «Fotografías»; aún no se han enviado.'
          : 'Texto añadido al borrador. Guarda el parte cuando esté listo.',
      )
      collapse()
    } catch (cause) {
      if (!request.signal.aborted)
        setError(cause instanceof Error ? cause.message : 'No se pudieron añadir las fotos.')
    } finally {
      if (controller.current === request) {
        controller.current = null
        setPhase('idle')
      }
    }
  }

  if (!open && !available && !announcement) return null

  return (
    <div className="min-w-0 space-y-2">
      {available || open ? (
        <Button
          ref={toggle}
          type="button"
          variant="outline"
          size="sm"
          className="min-h-11 max-sm:w-full"
          aria-expanded={open}
          {...(open ? { 'aria-controls': panelId } : {})}
          isDisabled={phase === 'applying' || (!editable && !open)}
          onPress={() => {
            if (open) {
              if (phase === 'applying') return
              if (source.trim() || photos.length) {
                setDiscardConfirmOpen(true)
                return
              }
              collapse()
            } else {
              setAnnouncement('')
              setOpen(true)
            }
          }}
        >
          <SparkleIcon size={18} aria-hidden="true" />
          {open
            ? fromChatGpt
              ? 'Cerrar propuesta'
              : 'Cerrar Lía'
            : 'Preparar parte con audio o fotos'}
        </Button>
      ) : null}
      {discardConfirmOpen ? (
        <AlertDialog
          open
          onOpenChange={(open) => {
            if (!open) setDiscardConfirmOpen(false)
          }}
        >
          <AlertDialogContent size="sm" className="app-dialog--alert">
            <AlertDialogHeader>
              <AlertDialogTitle>¿Descartar la nota y las fotos de esta propuesta?</AlertDialogTitle>
              <AlertDialogDescription>
                La propuesta se cerrará sin aplicar y no se guardará nada.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <Button variant="outline" onPress={() => setDiscardConfirmOpen(false)}>
                Seguir editando
              </Button>
              <Button
                variant="destructive"
                onPress={() => {
                  setDiscardConfirmOpen(false)
                  collapse()
                }}
              >
                Descartar propuesta
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
      <output className={announcement ? 'text-muted-foreground block text-sm' : 'sr-only'}>
        {announcement}
      </output>
      {open ? (
        <section
          id={panelId}
          aria-label="Preparar parte con Lía"
          className="border-primary/20 bg-primary/5 min-w-0 space-y-3 rounded-xl border p-3 sm:p-4"
        >
          {proposal ? (
            <>
              <h4 ref={reviewHeading} tabIndex={-1} className="text-sm font-semibold">
                {fromChatGpt ? 'Revisa la propuesta de ChatGPT' : 'Revisa el borrador'}
              </h4>
              {fromChatGpt && !currentReportAccess ? (
                <output className="text-muted-foreground text-sm">
                  {!hasConfirmedReport
                    ? 'Antes de añadir la propuesta, carga el estado actual del parte.'
                    : access.fetchStatus === 'fetching'
                      ? 'Comprobando acceso a Lía.'
                      : 'No se puede confirmar el acceso a Lía para esta visita.'}
                </output>
              ) : null}
              {!proposal.workDone.trim() && !data.notes.trim() ? (
                <p className="text-muted-foreground text-sm">
                  {fromChatGpt
                    ? 'Comprueba que la propuesta describe el trabajo realizado.'
                    : '¿Qué trabajo hiciste? La foto por sí sola no confirma qué se hizo.'}
                </p>
              ) : null}
              <fieldset disabled={busy || !canApply} className="grid min-w-0 gap-3 sm:grid-cols-2">
                {fields.map(([field, label, maximum, placeholder]) => {
                  const short = field === 'duration' || field === 'materials'
                  const Field = short ? TextField : TextareaField
                  return (
                    <Field
                      key={field}
                      label={label}
                      value={proposal[field]}
                      placeholder={placeholder}
                      maxLength={maximum}
                      className={short ? '' : 'sm:col-span-2'}
                      onChange={(value) => setProposal({ ...proposal, [field]: value })}
                    />
                  )
                })}
              </fieldset>
              {photos.length ? (
                <div className="space-y-2">
                  <p className="text-muted-foreground text-sm">
                    Las fotos quedarán pendientes en este dispositivo.
                  </p>
                  <VisitReportAiPhotos photos={photos} disabled={busy} onRemove={dropPhoto} />
                </div>
              ) : null}
              {combined && !combined.withinLimit ? (
                <p role="alert" className="text-destructive text-sm">
                  Acorta la propuesta para que quepa junto al texto existente.
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  className="min-h-11 max-sm:w-full"
                  isDisabled={
                    !canApply ||
                    busy ||
                    (!combined?.changed && !photos.length) ||
                    !combined?.withinLimit ||
                    (!online && !!photos.length)
                  }
                  onPress={() => void apply(proposal, true)}
                >
                  {phase === 'applying' ? 'Añadiendo al borrador…' : 'Añadir al borrador'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-11"
                  isDisabled={busy}
                  onPress={() => {
                    if (fromChatGpt) collapse()
                    else {
                      setProposal(null)
                      setError('')
                    }
                  }}
                >
                  {fromChatGpt ? 'No añadir' : 'Volver a la nota'}
                </Button>
              </div>
            </>
          ) : (
            <>
              <fieldset disabled={busy || dictating || !editable} className="min-w-0">
                <TextareaField
                  label="Nota rápida"
                  value={source}
                  maxLength={visitReportSourceLimit}
                  onChange={setSource}
                  placeholder="Cambié el condensador. Tardé 45 minutos."
                />
              </fieldset>
              {available && editable && !busy ? (
                <VisitReportVoice
                  tenantId={tenantId}
                  visitId={visitId}
                  onActiveChange={setDictating}
                  onTranscript={(text) =>
                    setSource((previous) =>
                      previous.trim() ? [previous.trimEnd(), text].join('\n') : text,
                    )
                  }
                />
              ) : null}
              <VisitReportAiPhotos
                photos={photos}
                disabled={busy || dictating || !editable}
                onChoose={choosePhotos}
                onRemove={dropPhoto}
              />
              <p className="text-muted-foreground text-xs">
                Lía recibe la nota y las fotos para analizarlas. Esto no guarda ni envía el parte.
              </p>
              {sourceTooLong ? (
                <p role="alert" className="text-destructive text-sm">
                  Acorta la nota a {visitReportSourceLimit} caracteres para preparar el borrador.
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                {available ? (
                  <Button
                    type="button"
                    className="min-h-11 max-sm:w-full"
                    isDisabled={
                      !editable ||
                      busy ||
                      dictating ||
                      sourceTooLong ||
                      (!source.trim() && !photos.length)
                    }
                    onPress={() => void prepare()}
                  >
                    {phase === 'generating' ? 'Preparando borrador…' : 'Preparar borrador'}
                  </Button>
                ) : null}
                {(error || !available) && source.trim() && !photos.length ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    isDisabled={!editable || busy || dictating}
                    onPress={() =>
                      void apply(
                        {
                          workDone: source,
                          incidents: '',
                          nextActions: '',
                          materials: '',
                          duration: '',
                        },
                        false,
                      )
                    }
                  >
                    Añadir nota sin IA
                  </Button>
                ) : null}
              </div>
            </>
          )}
          {!online ? (
            <output className="text-muted-foreground block text-sm">
              Sin conexión. Vuelve a conectarte para usar Lía o añadir las fotos.
            </output>
          ) : null}
          {error ? (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  )
}
