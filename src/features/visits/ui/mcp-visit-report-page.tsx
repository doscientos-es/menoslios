import { Button } from '@doscientos/ui'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

import { useSession } from '@/features/auth'
import { useBrowserOnline } from '@/shared/lib/use-browser-online'
import { PageLoading, PageNotFound } from '@/shared/ui/page-states'

import { mcpVisitReportQuery } from '../application/mcp-visit-report-review-query'
import { VisitReportEditor } from './visit-report-editor'

export function McpVisitReportPage({ reviewId }: { reviewId: string | undefined }) {
  const session = useSession()
  const online = useBrowserOnline()
  const review = useQuery({
    ...mcpVisitReportQuery(reviewId, session?.tenantId ?? undefined, session?.userId),
    enabled: online && Boolean(reviewId && session?.tenantId && session.userId),
  })
  const backTo = session?.role === 'admin' ? '/trabajos' : '/mi-jornada'
  if (review.isFetching && !review.data) return <PageLoading layout="workspace" />
  if (review.isError && !review.data)
    return (
      <section className="space-y-3">
        <h1 className="text-xl font-semibold">No se pudo cargar la propuesta</h1>
        <p role="alert">La visita y su parte no se han modificado.</p>
        <Button isDisabled={!online} onPress={() => void review.refetch()}>
          Reintentar
        </Button>
        <Link className="text-primary ml-3 underline" to={backTo}>
          Volver a mis trabajos
        </Link>
      </section>
    )
  if (!review.data || !session?.tenantId || !session.userId)
    return (
      <PageNotFound
        title={!online ? 'Conéctate para abrir el parte' : 'No se pudo abrir la propuesta'}
        description={
          !online
            ? 'La propuesta de ChatGPT requiere conexión.'
            : 'Comprueba que usas la misma cuenta y empresa. Si la visita sigue abierta y el enlace ha caducado, vuelve a preparar el parte en ChatGPT.'
        }
        backTo={backTo === '/mi-jornada' ? '/' : backTo}
        backLabel="Volver a mis trabajos"
      />
    )
  return (
    <section className="mx-auto max-w-4xl space-y-4">
      <div>
        <Link to={backTo} className="text-primary text-sm underline">
          Volver a mis trabajos
        </Link>
        <h1 className="mt-2 text-xl font-semibold">{review.data.visit.title}</h1>
        <p className="text-muted-foreground text-sm">
          Revisa la propuesta de ChatGPT antes de añadirla. El parte no se guarda por abrir este
          enlace.
        </p>
      </div>
      <VisitReportEditor
        key={JSON.stringify([session.tenantId, session.userId, reviewId])}
        visit={review.data.visit}
        tenantId={session.tenantId}
        userId={session.userId}
        incomingMcpProposal={review.data.suggestion}
      />
    </section>
  )
}
