import { Button } from '@doscientos/ui'
import { Link } from '@tanstack/react-router'

import { formatEuros, lineTotal } from '@/shared/domain/money'

import { isCompleteEstimateSuggestion, type EstimateSuggestion } from '../domain/suggestions'
import { ChatProposal } from './chat-presentation'

const quantityFormat = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 3 })

/** A suggestion is never applied until the user explicitly confirms it. */
export function EstimateSuggestionPreview({
  suggestion,
  onApply,
  blockedReason,
  applied,
  review,
}: {
  suggestion: EstimateSuggestion
  onApply?: () => void
  blockedReason?: string
  applied?: { isNew: boolean; onReview: () => void }
  review?: {
    title?: string
    client?: string
    actionLabel?: string
    onOpen?: (() => void) | undefined
    savedId?: string
  }
}) {
  const complete = suggestion.lines.filter(isCompleteEstimateSuggestion).length
  const incomplete = suggestion.lines.length - complete
  const priced = suggestion.lines.some((line) => line.unitPriceCents !== null)

  return (
    <ChatProposal title={review?.title ?? 'Propuesta de presupuesto'}>
      {review?.client ? (
        <p className="text-muted-foreground text-sm break-words">{review.client}</p>
      ) : (
        <p className="text-muted-foreground text-sm break-words whitespace-pre-wrap">
          {suggestion.message}
        </p>
      )}

      {suggestion.lines.length ? (
        <ul className="divide-border bg-muted/20 divide-y rounded-xl border">
          {suggestion.lines.map((line, index) => {
            const unit = line.unit === 'hora' || line.unit === 'horas' ? 'h' : line.unit
            const amount =
              line.quantity !== null && line.unitPriceCents !== null
                ? lineTotal(line.quantity, line.unitPriceCents)
                : null
            const price = line.unitPriceCents === null ? null : formatEuros(line.unitPriceCents)
            return (
              <li key={index} className="min-w-0 space-y-1 p-3">
                <p className="text-sm font-medium break-words">
                  {line.description ?? 'Descripción pendiente'}
                </p>
                {line.details ? (
                  <p className="text-muted-foreground text-xs break-words">{line.details}</p>
                ) : null}
                <p className="text-muted-foreground text-xs break-words tabular-nums">
                  {line.quantity === null
                    ? 'Cantidad pendiente'
                    : quantityFormat.format(line.quantity)}
                  {unit ? ` ${unit}` : ' · unidad pendiente'}
                  {price === null
                    ? ' · Precio pendiente'
                    : `${line.quantity === null ? ' · ' : ' × '}${price} / ${unit ?? 'unidad'}`}
                  {amount !== null && Number.isSafeInteger(amount) ? (
                    <strong className="text-foreground">
                      {' = '}
                      {formatEuros(amount)}
                    </strong>
                  ) : null}
                  {!line.kind ? ' · tipo pendiente' : ''}
                </p>
              </li>
            )
          })}
        </ul>
      ) : null}

      {priced ? <p className="text-muted-foreground text-xs">Importes sin IVA.</p> : null}
      {incomplete ? (
        <p className="text-muted-foreground text-xs">
          {incomplete === 1 ? 'Una partida necesita' : `${incomplete} partidas necesitan`} más
          datos.{' '}
          {onApply
            ? complete
              ? 'Solo se añadirán las partidas completas.'
              : 'Completa los datos antes de añadirlas.'
            : review?.onOpen
              ? 'Puedes completar los datos en el borrador.'
              : ''}
        </p>
      ) : null}
      {review?.savedId ? (
        <Link
          to="/presupuestos/$estimateId"
          params={{ estimateId: review.savedId }}
          className="text-primary inline-flex min-h-11 items-center text-sm font-medium underline"
          onClick={review.onOpen}
        >
          Abrir borrador guardado
        </Link>
      ) : review?.onOpen ? (
        <div className="space-y-2">
          <p className="text-muted-foreground text-xs">
            {review.client
              ? 'Revisa los datos antes de guardar el borrador.'
              : 'Elige el cliente y revisa las partidas antes de guardar.'}{' '}
            No se enviará al cliente.
          </p>
          <Button type="button" onPress={review.onOpen} className="min-h-11 max-sm:w-full">
            {review.actionLabel ?? 'Revisar presupuesto'}
          </Button>
        </div>
      ) : applied ? (
        <div className="space-y-2">
          <output className="text-primary block text-sm">
            {complete === 1 ? 'Partida añadida al editor.' : 'Partidas añadidas al editor.'}{' '}
            {applied.isNew
              ? 'Revisa y guarda el borrador.'
              : 'Revisa las partidas y el estado de guardado.'}
          </output>
          <Button
            type="button"
            variant="outline"
            onPress={applied.onReview}
            className="min-h-11 max-sm:w-full"
          >
            Revisar presupuesto
          </Button>
        </div>
      ) : onApply && complete ? (
        <div className="space-y-2">
          <p className="text-muted-foreground text-xs">
            Las partidas nuevas no sustituyen las que ya tienes.
          </p>
          <Button type="button" onPress={onApply} className="min-h-11 max-sm:w-full">
            Añadir al presupuesto
          </Button>
        </div>
      ) : blockedReason ? (
        <p className="text-muted-foreground text-sm">{blockedReason}</p>
      ) : null}
    </ChatProposal>
  )
}
