import { Button } from '@doscientos/ui'
import { Link } from '@tanstack/react-router'

import type { ClientProposal } from '../domain/chat-tools'
import { ChatProposal } from './chat-presentation'

const linkBase =
  'focus-visible:ring-ring inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none'

/**
 * A client proposed by Lía. Once saved it offers open, create-estimate and undo; while it still
 * needs a human look it opens the review form. Permissions only enable or disable the actions.
 */
export function ClientProposalCard({
  proposal,
  savedClientId,
  undone,
  canWriteClients,
  canWriteEstimates,
  onNavigate,
  onReview,
  onUndo,
}: {
  proposal: ClientProposal
  /** Id of the client the assistant already created, when it did. */
  savedClientId: string | null
  undone: boolean
  canWriteClients: boolean
  canWriteEstimates: boolean
  /** Called before following a link, so the panel can get out of the way. */
  onNavigate: () => void
  onReview: () => void
  onUndo: () => void
}) {
  const details = (fields: Array<string | null>) => (
    <p className="text-muted-foreground break-words">{fields.filter(Boolean).join(' · ')}</p>
  )

  if (!savedClientId)
    return (
      <ChatProposal title={`Nuevo cliente: ${proposal.name}`}>
        {details([proposal.email, proposal.phone, proposal.taxId, proposal.address])}
        <Button type="button" isDisabled={!canWriteClients} onPress={onReview}>
          Revisar formulario
        </Button>
      </ChatProposal>
    )

  return (
    <ChatProposal title={`Cliente creado: ${proposal.name}`}>
      {details([proposal.email, proposal.phone, proposal.taxId])}
      {undone ? (
        <p className="text-muted-foreground">Cliente deshecho.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/clientes/$clientId"
            params={{ clientId: savedClientId }}
            className={`${linkBase} bg-primary text-primary-foreground`}
            onClick={onNavigate}
          >
            Abrir
          </Link>
          {canWriteEstimates ? (
            <Link
              to="/presupuestos/nuevo"
              search={{ clientId: savedClientId, title: '', format: 'table', purpose: 'work' }}
              className={`${linkBase} border-input hover:bg-muted border`}
              onClick={onNavigate}
            >
              Crear presupuesto
            </Link>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            className="min-h-11"
            isDisabled={!canWriteClients}
            onPress={onUndo}
          >
            Deshacer
          </Button>
        </div>
      )}
    </ChatProposal>
  )
}
