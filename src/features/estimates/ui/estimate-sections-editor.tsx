import { Button, Card, CardContent, ConfirmDialog, IconButton } from '@doscientos/ui'
import { ArrowDown, ArrowUp, Copy, Plus, Trash } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'

import {
  estimateSectionLabels,
  estimateSectionLimits,
  isRequiredEstimateSection,
  type EstimateSection,
} from '@/shared/domain/estimate-document'
import type { CatalogItem, Estimate } from '@/shared/domain/types'
import { newId } from '@/shared/store/store'
import { TextField } from '@/shared/ui/form'

import {
  createEstimateSection,
  duplicateEstimateSection,
  ensureRequiredEstimateSections,
  requiredEstimateSectionsError,
  moveEstimateSection,
  replaceSectionLines,
  removeEstimateSection,
  suggestedSectionTitles,
} from '../domain/estimate-sections'
import {
  estimateFieldAnchor,
  useEstimateDraft,
  useEstimateFieldError,
  usePatchEstimate,
} from './estimate-draft-context'
import { EstimateSectionContentEditor } from './estimate-section-content-editor'
import { EstimateSectionPriceEditor } from './estimate-section-price-editor'
import { LinesEditor } from './lines-editor'

export function EstimateSectionsEditor({
  estimate,
  catalog = [],
  canRepair = false,
}: {
  estimate: Estimate
  catalog?: CatalogItem[]
  canRepair?: boolean
}) {
  const patchEstimate = usePatchEstimate()
  const sections = estimate.sections ?? []
  const [removing, setRemoving] = useState<EstimateSection | null>(null)
  const atLimit = sections.length >= estimateSectionLimits.sections
  const creating = Boolean(useEstimateDraft())
  const sectionsError = useEstimateFieldError('sections')
  const linesError = useEstimateFieldError('lines')
  const setSections = (value: EstimateSection[]) => patchEstimate(estimate.id, { sections: value })
  const updateSection = (value: EstimateSection) =>
    setSections(sections.map((section) => (section.id === value.id ? value : section)))

  useEffect(() => {
    if (!creating || estimate.status !== 'draft') return
    const current = estimate.sections ?? []
    const required = ensureRequiredEstimateSections(current, newId)
    if (required !== current) patchEstimate(estimate.id, { sections: required })
  }, [creating, estimate, patchEstimate])

  const requirementsError =
    !creating || sectionsError ? requiredEstimateSectionsError(estimate) : null

  return (
    <section aria-label="Secciones del presupuesto" className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Contenido de la propuesta</h2>
        <p className="text-muted-foreground text-sm">
          Precio y Servicios son secciones únicas y obligatorias. Puedes reordenarlas y añadir
          textos donde quieras.
        </p>
      </div>
      {requirementsError ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-destructive text-sm">
            {requirementsError}
          </p>
          {!creating && canRepair && estimate.status === 'draft' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onPress={() => setSections(ensureRequiredEstimateSections(sections, newId))}
            >
              Completar secciones obligatorias
            </Button>
          ) : null}
        </div>
      ) : null}
      {sections.length === 0 ? (
        <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">
          Añade la primera sección de tu propuesta.
        </p>
      ) : null}
      {sections.map((section, index) => (
        <Card key={section.id}>
          <CardContent className="space-y-4 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-muted-foreground text-xs font-medium">
                {index + 1}. {estimateSectionLabels[section.type]}
                {isRequiredEstimateSection(section.type) ? ' · Obligatoria' : ''}
              </p>
              <div className="flex gap-1">
                <IconButton
                  variant="ghost"
                  label={`Subir sección ${index + 1}`}
                  className="max-md:min-h-11 max-md:min-w-11"
                  isDisabled={index === 0}
                  onPress={() => setSections(moveEstimateSection(sections, section.id, -1))}
                >
                  <ArrowUp aria-hidden="true" className="size-4" />
                </IconButton>
                <IconButton
                  variant="ghost"
                  label={`Bajar sección ${index + 1}`}
                  className="max-md:min-h-11 max-md:min-w-11"
                  isDisabled={index === sections.length - 1}
                  onPress={() => setSections(moveEstimateSection(sections, section.id, 1))}
                >
                  <ArrowDown aria-hidden="true" className="size-4" />
                </IconButton>
                {!isRequiredEstimateSection(section.type) ? (
                  <>
                    <IconButton
                      variant="ghost"
                      label={`Duplicar sección ${index + 1}`}
                      isDisabled={atLimit}
                      onPress={() =>
                        patchEstimate(
                          estimate.id,
                          duplicateEstimateSection(estimate, section.id, newId),
                        )
                      }
                    >
                      <Copy aria-hidden="true" className="size-4" />
                    </IconButton>
                    <IconButton
                      variant="ghost"
                      label={`Eliminar sección ${index + 1}`}
                      onPress={() => setRemoving(section)}
                    >
                      <Trash aria-hidden="true" className="size-4" />
                    </IconButton>
                  </>
                ) : null}
              </div>
            </div>
            {section.type !== 'prices' ? (
              <div
                className="space-y-2"
                {...(sectionsError && !section.title.trim() ? estimateFieldAnchor('sections') : {})}
              >
                <TextField
                  label={`Título de la sección ${index + 1}`}
                  placeholder="Ej. Alcance del servicio"
                  value={section.title}
                  maxLength={200}
                  onChange={(title) => updateSection({ ...section, title })}
                  error={
                    sectionsError && !section.title.trim()
                      ? 'Escribe el título de esta sección.'
                      : undefined
                  }
                />
                {section.type === 'description' ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {suggestedSectionTitles(estimate, section.title).map((title) => (
                      <Button
                        key={title}
                        variant="outline"
                        size="sm"
                        className="max-w-full truncate"
                        onPress={() => updateSection({ ...section, title })}
                      >
                        {title}
                      </Button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
            {section.type === 'prices' ? (
              <>
                <EstimateSectionPriceEditor estimate={estimate} section={section} />
                <details
                  {...estimateFieldAnchor('lines')}
                  open={linesError ? true : undefined}
                  className={`rounded-lg border p-3 ${linesError ? 'border-destructive' : ''}`}
                >
                  <summary className="cursor-pointer font-medium">
                    Partidas y materiales del inventario
                  </summary>
                  <p className="text-muted-foreground my-3 text-sm">
                    Añade materiales del inventario para descontarlos al aceptar el presupuesto. Sus
                    precios se suman al importe.
                  </p>
                  <LinesEditor
                    estimate={{
                      ...estimate,
                      lines: estimate.lines.filter((line) => section.lineIds.includes(line.id)),
                    }}
                    catalog={catalog}
                    onChange={(lines) =>
                      patchEstimate(estimate.id, replaceSectionLines(estimate, section.id, lines))
                    }
                  />
                  {linesError ? (
                    <p role="alert" className="text-destructive mt-2 text-xs">
                      {linesError}
                    </p>
                  ) : null}
                </details>
              </>
            ) : (
              <EstimateSectionContentEditor section={section} onChange={updateSection} />
            )}
          </CardContent>
        </Card>
      ))}
      {sectionsError && sections.every((section) => section.title.trim()) ? (
        <p {...estimateFieldAnchor('sections')} role="alert" className="text-destructive text-sm">
          {sectionsError}
        </p>
      ) : null}
      <Button
        variant="outline"
        isDisabled={atLimit}
        onPress={() => setSections([...sections, createEstimateSection('description', newId)])}
      >
        <Plus aria-hidden="true" className="size-4" />
        Añadir sección de texto
      </Button>
      {atLimit ? (
        <p className="text-muted-foreground text-xs">
          Máximo {estimateSectionLimits.sections} secciones por presupuesto.
        </p>
      ) : null}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null)
        }}
        title="¿Eliminar sección?"
        description="Se eliminarán esta sección y su contenido."
        destructive
        confirmLabel="Eliminar sección"
        onConfirm={() => {
          if (removing) patchEstimate(estimate.id, removeEstimateSection(estimate, removing.id))
          setRemoving(null)
        }}
      />
    </section>
  )
}
