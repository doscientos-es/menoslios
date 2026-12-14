import { Badge, Button, buttonVariants } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'

import { formatEuros } from '@/shared/domain/money'
import { useTenantData } from '@/shared/store/store'
import { ContentError, ContentLoading } from '@/shared/ui/content-states'

import { getProforma, listProformas } from '../application/proforma-actions'
import { ProformaCreate } from './proforma-create'
import { ProformaDetail } from './proforma-detail'

export function ProformasWorkspace({
  id,
  estimateId,
  milestoneId,
  page = 1,
}: {
  id?: string | undefined
  estimateId?: string | undefined
  milestoneId?: string | undefined
  page?: number | undefined
}) {
  const { tenant, clients } = useTenantData()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const key = ['customer-proformas', tenant.id] as const
  const back = { tab: 'proformas', paginaProformas: page } as const
  const list = useQuery({
    queryKey: [...key, 'list', page],
    queryFn: () => listProformas(tenant.id, page - 1),
    enabled: !id,
  })
  const detail = useQuery({
    queryKey: [...key, 'detail', id],
    queryFn: () => getProforma(tenant.id, id ?? ''),
    enabled: Boolean(id && id !== 'nueva'),
  })

  if (id === 'nueva')
    return (
      <ProformaCreate
        key={`${tenant.id}:${estimateId ?? ''}:${milestoneId ?? ''}`}
        tenant={tenant}
        clients={clients}
        estimateId={estimateId}
        milestoneId={milestoneId}
        onSaved={(proforma) => {
          void queryClient.invalidateQueries({ queryKey: [...key, 'list'] })
          void navigate({ to: '/facturas', search: { ...back, proforma }, replace: true })
        }}
      />
    )

  if (id)
    return (
      <div className="space-y-4">
        <Link
          to="/facturas"
          search={back}
          className="text-primary inline-flex min-h-10 items-center text-sm underline"
        >
          Volver a proformas
        </Link>
        {detail.isPending ? (
          <ContentLoading label="Cargando proforma…" layout="detail" />
        ) : detail.isError ? (
          <ContentError title="No se pudo cargar la proforma." onRetry={detail.refetch} />
        ) : detail.data ? (
          <ProformaDetail
            key={`${tenant.id}:${id}`}
            proforma={detail.data}
            onChanged={() => queryClient.invalidateQueries({ queryKey: key })}
          />
        ) : (
          <output className="text-muted-foreground block text-sm">
            No encontramos esta proforma en la empresa actual.
          </output>
        )}
      </div>
    )

  return (
    <section aria-label="Proformas" className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Proformas</h2>
          <p className="text-muted-foreground text-sm">
            Documentos para tramitar anticipos o compras, sin efectos fiscales.
          </p>
        </div>
        <Link to="/facturas" search={{ ...back, proforma: 'nueva' }} className={buttonVariants()}>
          Nueva proforma
        </Link>
      </header>
      {list.isPending ? (
        <ContentLoading label="Cargando proformas…" layout="rows" />
      ) : list.isError ? (
        <ContentError title="No se pudieron cargar las proformas." onRetry={list.refetch} />
      ) : list.data.rows.length ? (
        <div className="border-border overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[34rem] text-sm">
            <thead className="bg-surface-subtle text-left">
              <tr>
                {['Proforma', 'Cliente', 'Estado', 'Total'].map((label) => (
                  <th key={label} scope="col" className="px-3 py-2 last:text-right">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {list.data.rows.map((row) => (
                <tr key={row.id}>
                  <td className="px-3 py-2">
                    <Link
                      to="/facturas"
                      search={{ ...back, proforma: row.id }}
                      className="text-primary inline-flex min-h-10 items-center font-medium underline"
                    >
                      {row.number}
                    </Link>
                    <p className="text-muted-foreground max-w-xs break-words">{row.concept}</p>
                  </td>
                  <td className="px-3 py-2">{row.recipient.name}</td>
                  <td className="px-3 py-2">
                    <Badge variant="outline">{row.cancelled_at ? 'Anulada' : 'Preparada'}</Badge>
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                    {formatEuros(row.total_cents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-muted-foreground border-border rounded-lg border p-4 text-sm">
          {page === 1
            ? 'Aún no hay proformas. Puedes crear una aquí o desde un presupuesto enviado o aceptado.'
            : 'No hay proformas en esta página.'}
        </p>
      )}
      {page > 1 || list.data?.hasNext ? (
        <nav
          aria-label="Páginas de proformas"
          className="flex items-center justify-end gap-3 text-sm"
        >
          {page > 1 ? (
            <Button
              size="sm"
              variant="outline"
              onPress={() =>
                void navigate({ to: '/facturas', search: { ...back, paginaProformas: page - 1 } })
              }
            >
              Anterior
            </Button>
          ) : null}
          <span>Página {page}</span>
          {list.data?.hasNext ? (
            <Button
              size="sm"
              variant="outline"
              onPress={() =>
                void navigate({ to: '/facturas', search: { ...back, paginaProformas: page + 1 } })
              }
            >
              Siguiente
            </Button>
          ) : null}
        </nav>
      ) : null}
    </section>
  )
}
