import { formatEuros } from '@/shared/domain/money'

import { type projectProfitability } from '../domain/accounting-project'

function profitabilityColor(percent: number | null) {
  if (percent === null) return 'text-muted-foreground'
  if (percent < 0) return 'text-[color:color-mix(in_srgb,var(--destructive)_52%,var(--foreground))]'
  if (percent <= 15)
    return 'text-[color:color-mix(in_srgb,var(--destructive)_82%,var(--foreground))]'
  if (percent <= 50) return 'text-orange-700'
  return 'text-[color:color-mix(in_srgb,var(--success)_75%,var(--foreground))]'
}

export function ProjectFinancialSummary({
  amounts,
}: {
  amounts: ReturnType<typeof projectProfitability>
}) {
  const { marginPercent } = amounts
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
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Rentabilidad del proyecto</dt>
          <dd className={`mt-1 font-semibold tabular-nums ${profitabilityColor(marginPercent)}`}>
            {marginPercent === null ? (
              <>
                <span aria-hidden="true">—</span>
                <span className="sr-only">Sin facturación positiva</span>
              </>
            ) : (
              `${marginPercent.toLocaleString('es-ES', { maximumFractionDigits: 1 })} %`
            )}
          </dd>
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
