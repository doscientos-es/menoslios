import { Button, Card, CardContent, CardHeader, CardTitle, Input, toast } from '@doscientos/ui'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { IncidentQuotePhotoPreview } from '@/features/incidents'
import { listVisitPhotoReferences } from '@/features/visits/application/visit-photo-actions'
import { formatEuros } from '@/shared/domain/money'
import type { EstimateLine } from '@/shared/domain/types'
import { FormField, SelectField, TextareaField } from '@/shared/ui/form'

import {
  saveProjectWorkReport,
  type ProjectVisitOption,
  type ProjectWorkReport,
} from '../application/project-actions'
import { projectHistoryKey } from '../application/project-history-actions'

type LineDraft = {
  progressPercent: string
  notes: string
  correctionReason: string
}

function todayLocal() {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function ProjectProgressReportForm({
  tenantId,
  estimateId,
  workOrderId,
  estimateLines,
  previousProgress,
  progressSequence,
  visits,
  usedVisitIds,
  draft,
}: {
  tenantId: string
  estimateId: string
  workOrderId: string | null
  estimateLines: EstimateLine[]
  previousProgress: Map<string, number>
  progressSequence: number
  visits: ProjectVisitOption[]
  usedVisitIds: string[]
  draft?: ProjectWorkReport
}) {
  const queryClient = useQueryClient()
  const operationId = useRef<string | null>(null)
  const [visitId, setVisitId] = useState(draft?.visitId ?? '')
  const [reportDate, setReportDate] = useState(draft?.reportDate ?? todayLocal())
  const [hours, setHours] = useState(String(draft?.hours ?? 0))
  const [materials, setMaterials] = useState(draft?.materials ?? '')
  const [notes, setNotes] = useState(draft?.notes ?? '')
  const [incidents, setIncidents] = useState(draft?.incidents ?? '')
  const [nextSteps, setNextSteps] = useState(draft?.nextSteps ?? '')
  const [lineDrafts, setLineDrafts] = useState<Record<string, LineDraft>>(() => {
    const saved = new Map((draft?.lines ?? []).map((line) => [line.estimateLineId, line]))
    return Object.fromEntries(
      estimateLines.map((line) => {
        const existing = saved.get(line.id)
        return [
          line.id,
          {
            progressPercent: String(
              existing?.progressPercent ?? previousProgress.get(line.id) ?? 0,
            ),
            notes: existing?.notes ?? '',
            correctionReason: existing?.correctionReason ?? '',
          },
        ]
      }),
    )
  })
  const visitPhotos = useQuery({
    queryKey: ['project-visit-photos', tenantId, visitId],
    queryFn: () => listVisitPhotoReferences(tenantId, visitId),
    enabled: Boolean(visitId),
    retry: false,
  })
  const mutation = useMutation({
    mutationFn: async (status: 'draft' | 'confirmed') => {
      const lineValues = estimateLines.map((line) => {
        const draftLine = lineDrafts[line.id]
        const progressPercent = Number(draftLine?.progressPercent)
        const previous = previousProgress.get(line.id) ?? 0
        if (!Number.isFinite(progressPercent) || progressPercent < 0 || progressPercent > 100)
          throw new Error(`El avance de «${line.description}» debe estar entre 0 y 100.`)
        if (
          status === 'confirmed' &&
          progressPercent < previous &&
          !draftLine?.correctionReason.trim()
        )
          throw new Error(`Indica el motivo de la corrección a la baja en «${line.description}».`)
        return {
          lineId: line.id,
          progressPercent,
          notes: draftLine?.notes ?? '',
          correctionReason: draftLine?.correctionReason ?? '',
        }
      })
      const requestId = operationId.current ?? crypto.randomUUID()
      operationId.current = requestId
      const hoursValue = Number(hours || 0)
      if (!Number.isFinite(hoursValue) || hoursValue < 0 || hoursValue > 10000)
        throw new Error('Las horas deben estar entre 0 y 10.000.')
      return saveProjectWorkReport({
        tenantId,
        estimateId,
        reportId: draft?.id ?? null,
        workOrderId,
        visitId: visitId || null,
        reportDate,
        expectedRevision: draft?.revision ?? 0,
        expectedProgressSequence: progressSequence,
        status,
        hours: hoursValue,
        materials,
        lines: lineValues,
        notes,
        incidents,
        nextSteps,
        operationId: requestId,
      })
    },
    onSuccess: async (result) => {
      operationId.current = null
      toast.success(result.status === 'confirmed' ? 'Parte confirmado' : 'Borrador guardado')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['project', tenantId, estimateId] }),
        queryClient.invalidateQueries({ queryKey: projectHistoryKey(tenantId, estimateId) }),
        queryClient.invalidateQueries({ queryKey: ['projects', tenantId] }),
      ])
    },
    onError: (error) =>
      toast.error('No se pudo guardar el parte', {
        description: error instanceof Error ? error.message : 'Los datos siguen en el formulario.',
      }),
  })

  function changeLine(lineId: string, value: Partial<LineDraft>) {
    operationId.current = null
    setLineDrafts((current) => ({
      ...current,
      [lineId]: {
        ...(current[lineId] ?? { progressPercent: '0', notes: '', correctionReason: '' }),
        ...value,
      },
    }))
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{draft ? 'Continuar borrador' : 'Crear parte de trabajo'}</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-5"
          onSubmit={(event) => {
            event.preventDefault()
            mutation.mutate('confirmed')
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Fecha de ejecución">
              <Input
                type="date"
                value={reportDate}
                onChange={(event) => {
                  operationId.current = null
                  setReportDate(event.target.value)
                }}
              />
            </FormField>
            <div className="text-muted-foreground flex flex-col justify-end pb-2 text-sm">
              La persona que registra queda vinculada automáticamente al confirmar.
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Horas de trabajo">
              <Input
                type="number"
                min={0}
                max={10000}
                step={0.25}
                inputMode="decimal"
                value={hours}
                onChange={(event) => {
                  operationId.current = null
                  setHours(event.target.value)
                }}
              />
            </FormField>
            <TextareaField
              label="Materiales utilizados"
              value={materials}
              onChange={(value) => {
                operationId.current = null
                setMaterials(value)
              }}
              placeholder="Materiales, cantidades u observaciones"
              maxLength={3000}
            />
          </div>

          {visits.length > 0 ? (
            <div className="space-y-3">
              <SelectField
                label="Visita relacionada (opcional)"
                value={visitId}
                onChange={(value) => {
                  operationId.current = null
                  setVisitId(value)
                }}
                options={[
                  { value: '', label: 'Parte independiente, sin visita' },
                  ...visits
                    .filter((visit) => !usedVisitIds.includes(visit.id) || visit.id === visitId)
                    .map((visit) => ({
                      value: visit.id,
                      label: `${new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' }).format(new Date(visit.scheduledStartAt))} · ${visit.status}`,
                    })),
                ]}
              />
              {visitId ? (
                <div className="space-y-2">
                  <p className="text-muted-foreground text-sm">
                    Evidencias fotográficas ya registradas en esta visita.
                  </p>
                  {visitPhotos.isPending ? <output>Cargando fotos…</output> : null}
                  {visitPhotos.isError ? (
                    <p role="alert" className="text-warning text-sm">
                      No se pudieron cargar las fotos de la visita.
                    </p>
                  ) : null}
                  {visitPhotos.data?.length ? (
                    <ul className="grid gap-2 sm:grid-cols-2">
                      {visitPhotos.data.map((photo, index) => (
                        <IncidentQuotePhotoPreview
                          key={photo.id}
                          tenantId={tenantId}
                          visitId={visitId}
                          photo={photo}
                          number={index + 1}
                        />
                      ))}
                    </ul>
                  ) : null}
                  {visitPhotos.isSuccess && visitPhotos.data.length === 0 ? (
                    <p className="text-muted-foreground text-sm">La visita no tiene fotos.</p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="space-y-3">
            <h3 className="font-medium">Avance acumulado por partida</h3>
            <div className="space-y-3">
              {estimateLines.map((line) => {
                const before = previousProgress.get(line.id) ?? 0
                const value = Number(lineDrafts[line.id]?.progressPercent ?? before)
                return (
                  <section key={line.id} className="border-border rounded-lg border p-3 sm:p-4">
                    <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h4 className="font-medium break-words">{line.description}</h4>
                        <p className="text-muted-foreground text-sm">
                          {line.quantity.toLocaleString('es-ES')} {line.unit} · avance anterior{' '}
                          {before} %
                        </p>
                      </div>
                      <p className="text-muted-foreground text-sm tabular-nums">
                        {formatEuros(
                          Math.round(
                            line.quantity * line.unitPriceCents * (1 - line.discountPercent / 100),
                          ),
                        )}
                      </p>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-3">
                      <FormField label="Nuevo avance acumulado (%)">
                        <Input
                          type="number"
                          min={0}
                          max={100}
                          step={0.1}
                          inputMode="decimal"
                          value={lineDrafts[line.id]?.progressPercent ?? String(before)}
                          onChange={(event) =>
                            changeLine(line.id, { progressPercent: event.target.value })
                          }
                        />
                      </FormField>
                      <TextareaField
                        label="Observaciones de la partida"
                        value={lineDrafts[line.id]?.notes ?? ''}
                        onChange={(value) => changeLine(line.id, { notes: value })}
                        placeholder="Trabajo realizado o pendiente"
                        maxLength={2000}
                      />
                      {Number.isFinite(value) && value < before ? (
                        <TextareaField
                          label="Motivo de la corrección"
                          value={lineDrafts[line.id]?.correctionReason ?? ''}
                          onChange={(reason) => changeLine(line.id, { correctionReason: reason })}
                          placeholder="Explica por qué se reduce el avance"
                          maxLength={1000}
                        />
                      ) : null}
                    </div>
                  </section>
                )
              })}
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <TextareaField
              label="Notas generales"
              value={notes}
              onChange={(value) => {
                operationId.current = null
                setNotes(value)
              }}
              placeholder="Resumen del trabajo realizado"
              maxLength={5000}
            />
            <TextareaField
              label="Incidencias o bloqueos"
              value={incidents}
              onChange={(value) => {
                operationId.current = null
                setIncidents(value)
              }}
              placeholder="Problemas que impiden avanzar"
              maxLength={3000}
            />
            <TextareaField
              label="Próximos pasos"
              value={nextSteps}
              onChange={(value) => {
                operationId.current = null
                setNextSteps(value)
              }}
              placeholder="Qué queda pendiente"
              maxLength={3000}
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              isDisabled={mutation.isPending}
              onPress={() => mutation.mutate('draft')}
            >
              {mutation.isPending && mutation.variables === 'draft'
                ? 'Guardando…'
                : 'Guardar borrador'}
            </Button>
            <Button type="submit" isDisabled={mutation.isPending}>
              {mutation.isPending && mutation.variables === 'confirmed'
                ? 'Confirmando…'
                : 'Confirmar parte'}
            </Button>
          </div>
          {mutation.isError ? (
            <p role="alert" className="text-destructive text-sm">
              {mutation.error.message} El formulario conserva los cambios para que puedas
              corregirlos o reintentar.
            </p>
          ) : null}
        </form>
      </CardContent>
    </Card>
  )
}
