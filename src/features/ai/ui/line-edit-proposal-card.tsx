import { Button } from '@doscientos/ui'

import { formatEuros } from '@/shared/domain/money'
import type { EstimateLine } from '@/shared/domain/types'

import type { estimateLineEditSchema } from '../domain/chat-tools'
import { ChatProposal } from './chat-presentation'

type LineEdit = (typeof estimateLineEditSchema)['_output']

const summary = (description: string, quantity: number, unit: string, cents: number) =>
  `${description} · ${quantity} ${unit} · ${formatEuros(cents)} / unidad`

/**
 * Change proposed for one line of the open estimate: the line as it is now next to the proposal.
 * Without the estimate open there is nothing to compare, so it only asks to open it.
 */
export function LineEditProposalCard({
  proposal,
  line,
  canApply,
  applied,
  onApply,
}: {
  proposal: LineEdit
  /** The line in the open draft, when that draft is the one the proposal is about. */
  line: EstimateLine | undefined
  /** An open, editable draft, a change that applies to it and permission to edit. */
  canApply: boolean
  applied: boolean
  onApply: () => void
}) {
  return (
    <ChatProposal title="Editar partida">
      {line ? (
        <div className="bg-muted/40 space-y-2 rounded-xl p-3 text-xs leading-relaxed">
          <p className="text-muted-foreground">
            Actual: {summary(line.description, line.quantity, line.unit, line.unitPriceCents)}
          </p>
          <p className="font-medium">
            Propuesta:{' '}
            {summary(
              proposal.description ?? line.description,
              proposal.quantity ?? line.quantity,
              proposal.unit ?? line.unit,
              proposal.unitPriceCents ?? line.unitPriceCents,
            )}
          </p>
        </div>
      ) : (
        <p>Abre el presupuesto en borrador para revisar esta partida.</p>
      )}
      <Button
        type="button"
        variant="outline"
        isDisabled={!canApply || applied}
        onPress={() => {
          if (canApply && !applied) onApply()
        }}
      >
        Aplicar al borrador
      </Button>
      {applied ? <p>Partida actualizada en el borrador. Revisa el presupuesto.</p> : null}
    </ChatProposal>
  )
}
