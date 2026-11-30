import { Button } from '@doscientos/ui'
import { useState } from 'react'

import type { EstimateSuggestion } from '@/features/ai'
import { formLimits } from '@/shared/domain/form-limits'
import { SelectField, TextField } from '@/shared/ui/form'

import { editableProposedLine, validatedProposedLine } from '../domain/estimate-from-proposal'

type SuggestedLine = EstimateSuggestion['lines'][number]

export function EstimateProposalReview({
  lines,
  onAdd,
  onDiscard,
}: {
  lines: ReadonlyArray<{ id: number; line: SuggestedLine }>
  onAdd: (id: number, line: SuggestedLine) => boolean
  onDiscard: (id: number) => void
}) {
  if (!lines.length) return null

  return (
    <section aria-labelledby="estimate-proposal-review-title" className="space-y-3">
      <div>
        <h2 id="estimate-proposal-review-title" className="text-lg font-semibold">
          Partidas por completar
        </h2>
        <p className="text-muted-foreground text-sm">
          Completa los datos que faltan o quita esas partidas antes de guardar.
        </p>
      </div>
      {lines.map(({ id, line }) => (
        <ReviewLine
          key={id}
          line={line}
          onAdd={(value) => onAdd(id, value)}
          onDiscard={() => onDiscard(id)}
        />
      ))}
    </section>
  )
}

function ReviewLine({
  line,
  onAdd,
  onDiscard,
}: {
  line: SuggestedLine
  onAdd: (line: SuggestedLine) => boolean
  onDiscard: () => void
}) {
  const [value, setValue] = useState(() => editableProposedLine(line))
  const [error, setError] = useState('')

  return (
    <fieldset className="border-border min-w-0 space-y-3 rounded-lg border px-4 pb-4">
      <legend className="max-w-full px-1 text-sm font-medium">
        {line.description ?? 'Partida sin descripción'}
      </legend>
      {line.details ? <p className="text-muted-foreground text-sm">{line.details}</p> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="Descripción"
          value={value.description}
          maxLength={formLimits.estimateLineDescription}
          onChange={(description) => setValue((previous) => ({ ...previous, description }))}
          placeholder="Ej. Instalación de equipo"
        />
        <SelectField
          label="Tipo"
          value={value.kind ?? ''}
          options={[
            { value: '', label: 'Sin seleccionar' },
            { value: 'material', label: 'Material' },
            { value: 'labor', label: 'Mano de obra' },
            { value: 'other', label: 'Otro' },
          ]}
          onChange={(kind) => {
            if (kind === '' || kind === 'material' || kind === 'labor' || kind === 'other')
              setValue((previous) => ({ ...previous, kind: kind || null }))
          }}
        />
        <TextField
          label="Unidad"
          value={value.unit}
          maxLength={formLimits.unit}
          onChange={(unit) => setValue((previous) => ({ ...previous, unit }))}
          placeholder="Ej. hora"
        />
        <TextField
          label="Cantidad"
          value={value.quantity}
          onChange={(quantity) => setValue((previous) => ({ ...previous, quantity }))}
          placeholder="Ej. 2,5"
        />
        <TextField
          label="Precio unitario (€)"
          value={value.price}
          onChange={(price) => setValue((previous) => ({ ...previous, price }))}
          placeholder="Ej. 35,00"
        />
      </div>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          onPress={() => {
            const valid = validatedProposedLine(value)
            setError(
              !valid
                ? 'Revisa la descripción, el tipo, la unidad, la cantidad y el precio.'
                : onAdd(valid)
                  ? ''
                  : 'No se pudo añadir la partida. Revisa el bloque de precios.',
            )
          }}
        >
          Añadir al presupuesto
        </Button>
        <Button type="button" size="sm" variant="ghost" onPress={onDiscard}>
          Quitar partida
        </Button>
      </div>
    </fieldset>
  )
}
