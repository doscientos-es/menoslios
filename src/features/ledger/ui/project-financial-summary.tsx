import { formatEuros } from '@/shared/domain/money'

import { type projectProfitability } from '../domain/accounting-project'

export function ProjectFinancialSummary({
  amounts,
}: {
  amounts: ReturnType<typeof projectProfitability>
}) {
  return (
    <div className="space-y-2">
      <dl className="grid grid-cols-2 gap-4 text-sm lg:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">Facturado sin IVA</dt>
          <dd className="mt-1 font-semibold tabular-nums">{formatEuros(amounts.billedCents)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Costes sin IVA</dt>
          <dd className="mt-1 font-semibold tabular-nums">
            {amounts.costCents === null ? 'No informados' : formatEuros(amounts.costCents)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Margen acumulado</dt>
          <dd
            className={`mt-1 font-semibold tabular-nums ${amounts.marginCents < 0 ? 'text-destructive' : ''}`}
          >
            {formatEuros(amounts.marginCents)}
            {amounts.marginPercent !== null ? (
              <span className="ml-2 text-xs">
                ({amounts.marginPercent.toLocaleString('es-ES', { maximumFractionDigits: 1 })} %)
              </span>
            ) : null}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Cobrado con IVA</dt>
          <dd className="mt-1 font-semibold tabular-nums">{formatEuros(amounts.collectedCents)}</dd>
        </div>
      </dl>
      {amounts.marginIsProvisional ? (
        <p className="text-muted-foreground text-xs">
          Margen provisional. {!amounts.hasInvoices ? 'Sin facturas emitidas. ' : null}
          {!amounts.costsReviewed ? 'Revisión de costes pendiente.' : null}
        </p>
      ) : null}
    </div>
  )
}
