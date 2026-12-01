import { Button } from '@doscientos/ui'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { Client } from '@/shared/domain/types'
import { openWhatsapp } from '@/shared/lib/whatsapp'

import {
  listPendingEstimateChangeRequests,
  resolveEstimateChangeRequest,
} from '../application/estimate-publication-actions'

export function EstimateChangeRequestInbox({
  tenantId,
  estimateId,
  client,
}: {
  tenantId: string
  estimateId: string
  client: Client | undefined
}) {
  const queryKey = ['estimate-change-requests', tenantId, estimateId]
  const [resolving, setResolving] = useState(false)
  const [resolveError, setResolveError] = useState('')
  const requests = useQuery({
    queryKey,
    queryFn: () => listPendingEstimateChangeRequests(tenantId, estimateId),
  })

  async function markReviewed(requestId: string) {
    setResolving(true)
    setResolveError('')
    try {
      await resolveEstimateChangeRequest(tenantId, requestId)
      await requests.refetch()
    } catch (error) {
      setResolveError(error instanceof Error ? error.message : 'No se pudo revisar la solicitud.')
    } finally {
      setResolving(false)
    }
  }

  if (requests.isPending) return null
  if (requests.isError) {
    return (
      <section className="border-border rounded-lg border p-4" aria-label="Solicitud de cambios">
        <p role="alert" className="text-destructive text-sm">
          No se pudo comprobar si el cliente ha pedido cambios.
        </p>
        <Button size="sm" variant="outline" onPress={() => void requests.refetch()}>
          Reintentar
        </Button>
      </section>
    )
  }
  const request = requests.data[0]
  if (!request) return null

  return (
    <section className="border-warning/40 bg-warning/5 space-y-3 rounded-lg border p-4">
      <div>
        <h2 className="font-semibold">Solicitud de cambios del cliente</h2>
        <p className="text-muted-foreground mt-1 text-xs">
          {request.requester_name} · {new Date(request.created_at).toLocaleString('es-ES')}
        </p>
      </div>
      <p className="text-sm whitespace-pre-wrap">{request.message}</p>
      <div className="flex flex-wrap gap-2">
        {client?.phone ? (
          <Button
            size="sm"
            variant="outline"
            onPress={() =>
              openWhatsapp(
                client.phone,
                `Hola ${request.requester_name}, hemos recibido tu solicitud de cambios para el presupuesto. Te contactamos para revisarla.`,
              )
            }
          >
            Responder por WhatsApp
          </Button>
        ) : null}
        <Button size="sm" isDisabled={resolving} onPress={() => void markReviewed(request.id)}>
          {resolving ? 'Guardando…' : 'Marcar como revisada'}
        </Button>
      </div>
      {resolveError ? (
        <p role="alert" className="text-destructive text-sm">
          {resolveError}
        </p>
      ) : null}
    </section>
  )
}
