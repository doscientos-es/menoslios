import { Card, CardContent } from '@doscientos/ui'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

import { formatEuros } from '@/shared/domain/money'
import { TablePagination, usePagination } from '@/shared/ui/use-pagination'

import {
  projectFinancialsQuery,
  projectSummaryQuery,
} from '../application/accounting-project-queries'
import type { AccountingProject } from '../domain/accounting-project'
import { ProjectExpenseList } from './project-expense-list'
import { ProjectFinancialSummary } from './project-financial-summary'
import { ProjectLoadError } from './project-load-error'

export function AccountingProjectDetail({
  tenantId,
  project,
}: {
  tenantId: string
  project: AccountingProject
}) {
  const query = useQuery(projectFinancialsQuery(tenantId, project.id))
  const summary = useQuery(projectSummaryQuery(tenantId, project.id))
  const incomePager = usePagination(query.data?.incomes ?? [], project.id)
  return (
    <section className="space-y-5" aria-label={`Proyecto ${project.title}`}>
      <Link
        to="/contabilidad"
        search={{ tab: 'proyectos' }}
        className="text-primary text-sm underline underline-offset-4"
      >
        ← Volver a proyectos
      </Link>
      <div>
        <h2 className="text-xl font-semibold break-words">{project.title}</h2>
        <p className="text-muted-foreground text-sm break-words">
          {project.number} · {project.clientName}
        </p>
        <Link
          to="/presupuestos/$estimateId"
          params={{ estimateId: project.id }}
          className="text-primary mt-2 inline-block text-sm underline"
        >
          Ver presupuesto aceptado
        </Link>
      </div>
      {query.isPending ? <output>Cargando ingresos y gastos…</output> : null}
      {query.isError ? <ProjectLoadError retry={() => void query.refetch()} /> : null}
      {query.data ? (
        <>
          <Card>
            <CardContent className="space-y-4 p-4 sm:p-5">
              {summary.isPending ? <output>Cargando rentabilidad…</output> : null}
              {summary.isError ? <ProjectLoadError retry={() => void summary.refetch()} /> : null}
              {summary.data ? <ProjectFinancialSummary amounts={summary.data} /> : null}
              <p className="text-muted-foreground text-sm">
                {!query.data.costsReviewed
                  ? 'Revisión de costes pendiente. El margen queda oculto hasta confirmar los costes.'
                  : query.data.hasContracts
                    ? 'Margen provisional según facturación y costes registrados del contrato.'
                    : 'Costes revisados por la oficina.'}{' '}
                Los gastos generales sin imputar quedan fuera. Los cobros incluyen IVA y no se suman
                de nuevo a los ingresos facturados.
              </p>
            </CardContent>
          </Card>
          <div className="grid min-w-0 gap-5 xl:grid-cols-2">
            <section className="min-w-0 space-y-3" aria-label="Ingresos del proyecto">
              <h3 className="font-semibold">Ingresos · Facturas emitidas</h3>
              {query.data.incomes.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  Aún no hay facturas emitidas para este proyecto.
                </p>
              ) : (
                <>
                  <ul className="divide-border bg-card divide-y rounded-xl border">
                    {incomePager.pageItems.map((income) => (
                      <li key={income.id} className="space-y-2 p-4 text-sm">
                        <Link
                          to="/facturas/$invoiceId"
                          params={{ invoiceId: income.id }}
                          className="text-primary font-medium break-words underline"
                        >
                          {income.number} · {income.concept}
                        </Link>
                        <p className="text-muted-foreground">{income.date}</p>
                        <p className="font-medium tabular-nums">
                          {formatEuros(income.netCents)} sin IVA
                        </p>
                        <p className="text-muted-foreground tabular-nums">
                          Total: {formatEuros(income.grossCents)} · Cobrado:{' '}
                          {formatEuros(income.collectedCents)} con IVA
                        </p>
                      </li>
                    ))}
                  </ul>
                  <TablePagination controller={incomePager} noun="facturas" />
                </>
              )}
            </section>
            <section className="min-w-0 space-y-3" aria-label="Gastos del proyecto">
              <h3 className="font-semibold">Gastos · Costes e imputaciones</h3>
              <ProjectExpenseList expenses={query.data.expenses} projectId={project.id} />
            </section>
          </div>
        </>
      ) : null}
    </section>
  )
}
