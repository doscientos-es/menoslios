import { Button } from '@doscientos/ui'
import { ArrowRight, ClipboardText } from '@phosphor-icons/react'
import { Link } from '@tanstack/react-router'
import { useId } from 'react'

import { formatEuros, lineTotal } from '@/shared/domain/money'

import { isCompleteEstimateSuggestion, type EstimateSuggestion } from '../domain/suggestions'
import { isRoutineEstimateProposalText } from './estimate-proposal-presentation'

const quantityFormat = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 3 })

type ProposalReview = {
  title?: string
  client?: string
  onOpen?: (() => void) | undefined
  savedId?: string
  /** Quick actions on a draft Lía already saved; the draft is never sent automatically. */
  onUndo?: (() => void) | undefined
  onReviewSend?: (() => void) | undefined
  undone?: boolean
}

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
  blockedReason?: string | undefined
  applied?: { isNew: boolean; onReview: () => void }
  review?: ProposalReview | undefined
}) {
  const titleId = useId()
  const items = suggestion.lines.map((line) => ({
    line,
    amount:
      line.quantity !== null && line.unitPriceCents !== null
        ? lineTotal(line.quantity, line.unitPriceCents)
        : null,
  }))
  const complete = items.filter(({ line }) => isCompleteEstimateSuggestion(line)).length
  const incomplete = items.length - complete
  const priced = items.filter(({ amount }) => amount !== null)
  const subtotal = priced.reduce((sum, { amount }) => sum + (amount ?? 0), 0)
  const invalidAmounts =
    !Number.isSafeInteger(subtotal) || priced.some(({ amount }) => !Number.isSafeInteger(amount))
  const partial = priced.length !== items.length
  const showNote = !isRoutineEstimateProposalText(suggestion.message)
  const action = review?.undone ? (
    <output className="text-muted-foreground block text-sm">Borrador deshecho.</output>
  ) : review?.savedId ? (
    <div className="space-y-2">
      <output className="text-primary block text-xs">
        Guardado como borrador. No se ha enviado.
      </output>
      <div className="flex flex-wrap items-center gap-2">
        <Link
          to="/presupuestos/$estimateId"
          params={{ estimateId: review.savedId }}
          className="bg-primary text-primary-foreground focus-visible:ring-ring inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none"
          onClick={review.onOpen}
        >
          Abrir <ArrowRight aria-hidden="true" size={16} />
        </Link>
        {review.onReviewSend ? (
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onPress={review.onReviewSend}
          >
            Revisar envío
          </Button>
        ) : null}
        {review.onUndo ? (
          <Button type="button" variant="ghost" className="min-h-11" onPress={review.onUndo}>
            Deshacer
          </Button>
        ) : null}
      </div>
    </div>
  ) : review?.onOpen ? (
    <Button type="button" onPress={review.onOpen} className="min-h-11 w-full">
      Revisar borrador <ArrowRight aria-hidden="true" size={16} />
    </Button>
  ) : applied ? (
    <Button type="button" variant="outline" onPress={applied.onReview} className="min-h-11 w-full">
      Volver al presupuesto <ArrowRight aria-hidden="true" size={16} />
    </Button>
  ) : onApply && complete && !invalidAmounts ? (
    <Button type="button" onPress={onApply} className="min-h-11 w-full">
      Añadir al borrador <ArrowRight aria-hidden="true" size={16} />
    </Button>
  ) : null

  return (
    <article
      aria-labelledby={titleId}
      className="border-border bg-background min-w-0 overflow-hidden rounded-xl border text-sm"
    >
      <header className="border-border bg-muted/35 flex items-start gap-3 border-b px-3 py-3.5 sm:px-4">
        <span className="text-primary bg-primary/10 grid size-9 shrink-0 place-items-center rounded-lg">
          <ClipboardText aria-hidden="true" size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 id={titleId} className="font-semibold wrap-anywhere">
            {review?.title ?? 'Propuesta de presupuesto'}
          </h3>
          <p className="text-muted-foreground mt-1 text-xs wrap-anywhere">
            {review?.client ? (
              <>
                Cliente: <span className="text-foreground font-medium">{review.client}</span>
              </>
            ) : (
              'Cliente por elegir'
            )}
            {items.length > 0 ? (
              <> · {items.length === 1 ? '1 partida' : `${items.length} partidas`}</>
            ) : null}
          </p>
        </div>
      </header>

      {showNote ? (
        <p className="px-3 pt-3 leading-relaxed wrap-anywhere whitespace-pre-wrap sm:px-4">
          {suggestion.message}
        </p>
      ) : null}

      {items.length ? (
        <ul className="divide-border divide-y px-3 sm:px-4">
          {items.map(({ line, amount }, index) => {
            const unit = line.unit === 'hora' || line.unit === 'horas' ? 'h' : line.unit
            const price = line.unitPriceCents === null ? null : formatEuros(line.unitPriceCents)
            const quantity = line.quantity === null ? null : quantityFormat.format(line.quantity)
            const fields: string[] = []
            if (!line.description) fields.push('Descripción')
            if (!line.kind) fields.push('Tipo')
            if (!unit) fields.push('Unidad')
            if (quantity === null) fields.push('Cantidad')
            if (price === null) fields.push('Precio')
            return (
              <li
                key={index}
                className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-3"
              >
                <div className="min-w-0 flex-[1_1_10rem] space-y-0.5">
                  <p className="font-medium wrap-anywhere">
                    {line.description ?? 'Partida sin descripción'}
                  </p>
                  {line.details ? (
                    <p className="text-muted-foreground text-xs wrap-anywhere">{line.details}</p>
                  ) : null}
                  <p className="text-muted-foreground text-xs wrap-anywhere tabular-nums">
                    {quantity !== null ? `${quantity}${unit ? ` ${unit}` : ''}` : null}
                    {price !== null
                      ? `${quantity === null ? '' : ' × '}${price}${unit ? ` / ${unit}` : ''}`
                      : null}
                  </p>
                  {fields.length ? (
                    <p className="text-muted-foreground text-xs wrap-anywhere">
                      Pendiente: {fields.join(', ').toLocaleLowerCase('es')}.
                    </p>
                  ) : null}
                </div>
                {amount !== null && Number.isSafeInteger(amount) ? (
                  <span className="ml-auto shrink-0 font-semibold tabular-nums">
                    {formatEuros(amount)}
                  </span>
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="text-muted-foreground px-3 py-3 text-xs sm:px-4">Sin partidas todavía.</p>
      )}

      <footer className="border-border space-y-2.5 border-t px-3 py-3 sm:px-4">
        {priced.length && !invalidAmounts ? (
          <dl className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
            <dt className="font-medium">
              {partial ? 'Subtotal parcial' : 'Subtotal de las partidas'}{' '}
              <span className="text-muted-foreground font-normal">· sin IVA</span>
            </dt>
            <dd className="ml-auto text-base font-semibold tabular-nums">
              {formatEuros(subtotal)}
            </dd>
          </dl>
        ) : null}
        {partial && priced.length > 0 && !invalidAmounts ? (
          <p className="text-muted-foreground text-xs">
            Solo incluye {priced.length} de {items.length} partidas con cantidad y precio.
          </p>
        ) : null}
        {invalidAmounts ? (
          <p role="alert" className="text-destructive text-sm">
            No se puede calcular el subtotal con estos importes. Revisa las cantidades y los
            precios.
          </p>
        ) : null}
        {blockedReason ? <p className="text-muted-foreground text-sm">{blockedReason}</p> : null}
        {applied ? (
          <output className="text-primary block text-xs">
            {complete === 1 ? 'Partida añadida al editor.' : 'Partidas añadidas al editor.'}{' '}
            {applied.isNew ? 'Aún no has guardado el borrador.' : 'Revisa su estado de guardado.'}
          </output>
        ) : null}
        {incomplete ? (
          <p className="text-muted-foreground text-xs">
            {incomplete === 1
              ? '1 partida por completar.'
              : `${incomplete} partidas por completar.`}{' '}
            {applied
              ? incomplete === 1
                ? 'No se añadió al borrador.'
                : 'No se añadieron al borrador.'
              : onApply && complete && !invalidAmounts
                ? 'Solo se añadirán las completas.'
                : null}
          </p>
        ) : null}
        {action}
        {review?.onOpen && !review.savedId ? (
          <p className="text-muted-foreground text-center text-xs">
            No se guardará ni se enviará todavía.
          </p>
        ) : null}
      </footer>
    </article>
  )
}
