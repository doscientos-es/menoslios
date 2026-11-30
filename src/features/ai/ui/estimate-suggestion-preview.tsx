import { Button } from '@doscientos/ui'
import { Link } from '@tanstack/react-router'

import { formatEuros } from '@/shared/domain/money'

import { isCompleteEstimateSuggestion, type EstimateSuggestion } from '../domain/suggestions'
import { ChatProposal } from './chat-presentation'

/** A suggestion is never applied until the user explicitly confirms it. */
export function EstimateSuggestionPreview({
  suggestion,
  onApply,
  disabled = false,
  review,
}: {
  suggestion: EstimateSuggestion
  onApply?: () => void
  disabled?: boolean
  review?: {
    title: string
    client: string
    onOpen?: (() => void) | undefined
    savedId?: string
  }
}) {
  const complete = suggestion.lines.filter(isCompleteEstimateSuggestion).length
  const incomplete = suggestion.lines.length - complete

  return (
    <ChatProposal title={review?.title ?? 'Propuesta de presupuesto'}>
      {review ? (
        <p className="text-muted-foreground text-sm break-words">{review.client}</p>
      ) : (
        <p className="text-muted-foreground text-sm break-words whitespace-pre-wrap">
          {suggestion.message}
        </p>
      )}

      {suggestion.lines.length ? (
        <ul className="divide-border bg-muted/20 divide-y rounded-xl border">
          {suggestion.lines.map((line, index) => (
            <li
              key={index}
              className="flex min-w-0 flex-wrap items-start justify-between gap-2 p-3"
            >
              <div className="min-w-0 flex-1 basis-36 space-y-1">
                <p className="text-sm font-medium break-words">
                  {line.description ?? 'Descripción pendiente'}
                </p>
                {line.details ? (
                  <p className="text-muted-foreground text-xs break-words">{line.details}</p>
                ) : null}
                <p className="text-muted-foreground text-xs">
                  {line.quantity === null ? 'Cantidad pendiente' : line.quantity}{' '}
                  {line.unit ?? '· unidad pendiente'}
                  {!line.kind ? ' · tipo pendiente' : ''}
                </p>
              </div>
              <p className="max-w-full text-right text-sm font-medium break-words tabular-nums">
                {line.unitPriceCents === null
                  ? 'Precio pendiente'
                  : `${formatEuros(line.unitPriceCents)} / ${line.unit ?? 'unidad'}`}
              </p>
            </li>
          ))}
        </ul>
      ) : null}

      {incomplete ? (
        <p className="text-muted-foreground text-xs">
          {incomplete === 1 ? 'Una partida necesita' : `${incomplete} partidas necesitan`} más
          datos.{review ? '' : ' No se añadirán precios ni cantidades inventados.'}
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
        <Button type="button" onPress={review.onOpen} className="max-sm:w-full">
          Revisar presupuesto
        </Button>
      ) : !review && onApply && complete ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-muted-foreground text-xs">
            Se añadirán como partidas nuevas; no sustituyen las ya añadidas. Revísalas antes de
            guardar.
          </p>
          <Button type="button" onPress={onApply} isDisabled={disabled}>
            Añadir {complete === 1 ? '1 partida' : `${complete} partidas`}
          </Button>
        </div>
      ) : null}
    </ChatProposal>
  )
}
