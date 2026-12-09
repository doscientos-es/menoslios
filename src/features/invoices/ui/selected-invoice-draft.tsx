import { Button } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

import { useTenantData } from '@/shared/store/store'
import { WorkerLoading } from '@/shared/ui/worker-state'

import { invoiceDraftsQueryKey, loadOpenInvoiceDraft } from '../application/invoice-draft-actions'
import { workBillingQueueKey } from '../application/work-billing-queue-actions'
import type { InvoiceDraftSource } from '../domain/invoice-draft'
import { InvoiceDraftItem } from './invoice-draft-item'

export function SelectedInvoiceDraft({
  tenantId,
  userId,
  source,
  draftId,
}: {
  tenantId: string
  userId: string
  source: InvoiceDraftSource
  draftId: string
}) {
  const { tenant } = useTenantData()
  const library = tenant.id === tenantId ? tenant.documentLibrary : undefined
  const client = useQueryClient()
  const draft = useQuery({
    queryKey: [...invoiceDraftsQueryKey(source, tenantId), 'selected', userId, draftId],
    queryFn: () => loadOpenInvoiceDraft(source, tenantId, draftId),
    staleTime: 0,
    retry: false,
  })

  async function refresh() {
    await Promise.all([
      client.invalidateQueries({ queryKey: invoiceDraftsQueryKey(source, tenantId) }),
      client.invalidateQueries({ queryKey: workBillingQueueKey(tenantId, userId) }),
      client.invalidateQueries({ queryKey: ['invoice-list', tenantId] }),
      client.invalidateQueries({ queryKey: ['accounting-projects', tenantId] }),
      client.invalidateQueries({ queryKey: ['invoice-list-count', tenantId] }),
      client.invalidateQueries({ queryKey: ['invoice-collection-totals', tenantId] }),
    ])
  }

  return (
    <section aria-label="Revisión del borrador" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Revisar borrador de factura</h2>
        <Link
          to="/facturas"
          search={{ tab: 'trabajos' }}
          className="text-primary inline-flex min-h-11 items-center text-sm font-medium underline"
        >
          Volver a trabajos por facturar
        </Link>
      </div>
      {draft.isPending ? <WorkerLoading label="Buscando el borrador…" /> : null}
      {draft.isError ? (
        <div role="alert" className="space-y-2 text-sm">
          <p>No se pudo comprobar el borrador.</p>
          <Button size="sm" variant="outline" onPress={() => void draft.refetch()}>
            Reintentar
          </Button>
        </div>
      ) : null}
      {draft.isSuccess ? (
        draft.data ? (
          <ul>
            <InvoiceDraftItem draft={draft.data} refresh={refresh} library={library} />
          </ul>
        ) : (
          <p className="text-muted-foreground text-sm">
            Este borrador ya no está disponible. Puede que ya se haya emitido.
          </p>
        )
      ) : null}
    </section>
  )
}
