import { Button } from '@doscientos/ui'
import { SparkleIcon } from '@phosphor-icons/react'
import { useEffect, useId, useRef, useState } from 'react'

import {
  requestVisitReportSuggestion,
  useAiVisitReportAccess,
  visitReportSourceLimit,
  visitReportSuggestionLimit,
  type VisitReportSuggestion,
} from '@/features/ai'
import { browserOnline } from '@/shared/lib/use-browser-online'
import { TextareaField } from '@/shared/ui/form'

import type { VisitReportData } from '../application/visit-report-actions'
import { appendVisitReportSuggestion } from '../domain/visit-report-ai-draft'

const fields = [
  ['workDone', 'Trabajo realizado'],
  ['incidents', 'Incidencias observadas'],
  ['nextActions', 'Siguientes pasos'],
] as const

export function VisitReportAiDraft({
  tenantId,
  visitId,
  userId,
  online,
  editable,
  data,
  onApply,
}: {
  tenantId: string
  visitId: string
  userId: string
  online: boolean
  editable: boolean
  data: VisitReportData
  onApply: (next: VisitReportData) => void
}) {
  const access = useAiVisitReportAccess(tenantId, visitId, userId, online && editable)
  const available = online && access.data === true
  const [open, setOpen] = useState(false)
  const [source, setSource] = useState('')
  const [proposal, setProposal] = useState<VisitReportSuggestion | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [applied, setApplied] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const reviewHeading = useRef<HTMLHeadingElement>(null)
  const panelId = useId()
  const hasProposal = proposal !== null
  const combined = proposal ? appendVisitReportSuggestion(data, proposal) : null
  const manual = appendVisitReportSuggestion(data, {
    workDone: source,
    incidents: '',
    nextActions: '',
  })

  useEffect(() => () => controller.current?.abort(), [])
  useEffect(() => {
    if (hasProposal) reviewHeading.current?.focus()
  }, [hasProposal])

  function collapse() {
    controller.current?.abort()
    controller.current = null
    setBusy(false)
    setOpen(false)
    setSource('')
    setError('')
    setProposal(null)
    toggle.current?.focus()
  }

  async function prepare() {
    if (!available || !browserOnline() || !editable || !source.trim() || controller.current) return
    const request = new AbortController()
    controller.current = request
    setBusy(true)
    setError('')
    try {
      const result = await requestVisitReportSuggestion(tenantId, visitId, source, request.signal)
      if (request.signal.aborted) return
      if (!fields.some(([field]) => result[field].trim())) {
        setError('No encontré información para el parte. Puedes añadir tu nota tal cual.')
        return
      }
      setProposal(result)
    } catch (cause) {
      if (!request.signal.aborted)
        setError(cause instanceof Error ? cause.message : 'No se pudo preparar la propuesta.')
    } finally {
      if (controller.current === request) {
        controller.current = null
        setBusy(false)
      }
    }
  }

  function apply(result: typeof manual | null) {
    if (!editable || busy || !result?.changed || !result.withinLimit) return
    onApply({ ...data, notes: result.notes, next_actions: result.nextActions })
    setApplied(true)
    collapse()
  }

  if (!open && !available && !applied) return null

  return (
    <div className="min-w-0 space-y-2">
      {available || open ? (
        <Button
          ref={toggle}
          type="button"
          variant="ghost"
          size="sm"
          className="min-h-11"
          aria-expanded={open}
          {...(open ? { 'aria-controls': panelId } : {})}
          isDisabled={!editable && !open}
          onPress={() => {
            if (open) collapse()
            else {
              setApplied(false)
              setOpen(true)
            }
          }}
        >
          <SparkleIcon size={18} aria-hidden="true" />
          {open ? 'Cerrar ayuda de Lía' : 'Preparar parte con Lía'}
        </Button>
      ) : null}
      <output className={applied ? 'text-muted-foreground block text-sm' : 'sr-only'}>
        {applied ? 'Texto añadido al borrador. Guarda el parte cuando esté listo.' : ''}
      </output>
      {open ? (
        <div id={panelId} className="bg-muted/35 min-w-0 space-y-3 rounded-lg p-3">
          {proposal ? (
            <>
              <h5 ref={reviewHeading} tabIndex={-1} className="text-sm font-medium">
                Revisa la propuesta
              </h5>
              {fields.map(([field, label]) => (
                <TextareaField
                  key={field}
                  label={label}
                  value={proposal[field]}
                  placeholder=""
                  maxLength={visitReportSuggestionLimit}
                  onChange={(value) => setProposal({ ...proposal, [field]: value })}
                />
              ))}
              <p className="text-muted-foreground text-sm">
                El texto se añade al borrador sin sustituir lo que ya has escrito.
              </p>
              {combined && !combined.withinLimit ? (
                <p role="alert" className="text-destructive text-sm">
                  Acorta la propuesta para que quepa junto al texto existente.
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  className="min-h-11 max-sm:w-full"
                  isDisabled={!editable || !combined?.changed || !combined.withinLimit}
                  onPress={() => apply(combined)}
                >
                  Añadir al borrador
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-11"
                  onPress={() => setProposal(null)}
                >
                  Volver a la nota
                </Button>
              </div>
            </>
          ) : (
            <>
              <fieldset disabled={busy} className="min-w-0">
                <TextareaField
                  label="Nota rápida"
                  value={source}
                  maxLength={visitReportSourceLimit}
                  onChange={setSource}
                  placeholder="Qué hiciste, qué encontraste y qué queda pendiente"
                  helper="Se envían esta nota y el título de la visita para preparar la propuesta."
                />
              </fieldset>
              <output className="text-muted-foreground block text-sm empty:sr-only">
                {busy
                  ? 'Preparando propuesta…'
                  : !online
                    ? 'Sin conexión. Puedes añadir la nota tal cual.'
                    : ''}
              </output>
              {error ? (
                <p role="alert" className="text-destructive text-sm">
                  {error}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                {available ? (
                  <Button
                    type="button"
                    className="min-h-11 max-sm:w-full"
                    isDisabled={!editable || busy || !source.trim()}
                    onPress={() => void prepare()}
                  >
                    {error ? 'Volver a intentar' : 'Preparar propuesta'}
                  </Button>
                ) : null}
                {error || !available ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    isDisabled={!editable || busy || !manual.changed || !manual.withinLimit}
                    onPress={() => apply(manual)}
                  >
                    Añadir nota sin IA
                  </Button>
                ) : null}
              </div>
              {(error || !available) && !manual.withinLimit ? (
                <p role="alert" className="text-destructive text-sm">
                  Acorta la nota para no superar el límite del parte.
                </p>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}
