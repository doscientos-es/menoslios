import { Button } from '@doscientos/ui'
import { ArrowRight, Receipt } from '@phosphor-icons/react'
import { useState } from 'react'

import { formatEuros } from '@/shared/domain/money'

import type { purchaseProposalSchema } from '../domain/chat-tools'
import { ChatProposal } from './chat-presentation'

type Proposal = typeof purchaseProposalSchema._output

export function PurchaseProposalCard({
  proposal,
  hasPhoto,
  onContinue,
}: {
  proposal: Proposal
  hasPhoto: boolean
  onContinue: () => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const total = proposal.grossCents

  return (
    <ChatProposal title="Compra lista para revisar">
      <div className="space-y-1">
        <p className="font-medium">
          {proposal.issuerName ?? proposal.concept ?? 'Ticket de compra'}
        </p>
        <p className="text-muted-foreground text-xs">
          {proposal.date ?? 'Fecha no identificada'}
          {total === null ? ' · Total pendiente de revisar' : ` · ${formatEuros(total)} con IVA`}
        </p>
        {proposal.materials.length ? (
          <ul className="text-muted-foreground list-inside list-disc pt-1 text-xs">
            {proposal.materials.slice(0, 5).map((material, index) => (
              <li key={`${material.reference ?? material.name}-${index}`}>
                {material.name}
                {material.quantity === null ? '' : ` · ${material.quantity} ${material.unit ?? ''}`}
              </li>
            ))}
            {proposal.materials.length > 5 ? <li>Y {proposal.materials.length - 5} más</li> : null}
          </ul>
        ) : null}
      </div>
      <p className="text-muted-foreground text-xs">
        Lía no guardará nada todavía. En Contabilidad podrás corregir los datos, adjuntar la foto y
        decidir qué materiales sumar al inventario.
      </p>
      <Button
        type="button"
        className="min-h-11"
        isDisabled={!hasPhoto || busy}
        onPress={() => {
          setBusy(true)
          setError('')
          void onContinue()
            .catch((cause: unknown) => {
              setError(cause instanceof Error ? cause.message : 'No se pudo abrir la compra.')
            })
            .finally(() => setBusy(false))
        }}
      >
        <Receipt aria-hidden="true" className="size-4" />
        {busy ? 'Preparando compra…' : 'Revisar compra'}
        <ArrowRight aria-hidden="true" className="size-4" />
      </Button>
      {!hasPhoto ? (
        <p role="alert" className="text-destructive text-xs">
          No encuentro una foto adjunta. Vuelve a enviarla con el ticket.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      ) : null}
    </ChatProposal>
  )
}
