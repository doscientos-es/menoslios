import {
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@doscientos/ui'

import type { QuarterVat } from '@/shared/domain/csv'
import { formatEuros } from '@/shared/domain/money'
import type { LedgerEntry } from '@/shared/domain/types'
import { StatCard } from '@/shared/ui/stat-card'
import { TableTotalsFooter } from '@/shared/ui/table-totals-footer'

import { ledgerScope, quarterRange } from '../domain/ledger-quarter'

const columns = [
  ['salesBase', 'Base ventas'],
  ['collected', 'Devengado'],
  ['purchasesBase', 'Base compras'],
  ['paid', 'Deducible estimado'],
  ['toPay', 'Saldo'],
] as const

export function LedgerVatReport({
  entries,
  quarters,
  downloadBook,
  partial,
}: {
  entries: LedgerEntry[]
  quarters: QuarterVat[]
  downloadBook: (rows: LedgerEntry[], name: string) => void
  partial: boolean
}) {
  if (!quarters.length)
    return (
      <output className="text-muted-foreground block text-sm">
        No hay apuntes en este periodo fiscal. Revisa las fechas o limpia los filtros.
      </output>
    )
  const totals = { salesBase: 0, collected: 0, purchasesBase: 0, paid: 0, toPay: 0 }
  for (const q of quarters) for (const [key] of columns) totals[key] += q[key]
  const review = entries.filter((entry) => entry.supplierFiscal?.taxState === 'review')
  return (
    <section className="space-y-4" aria-label="Estimación trimestral de IVA">
      <div className="grid gap-3 md:grid-cols-3">
        <StatCard label="IVA devengado" value={formatEuros(totals.collected)} />
        <StatCard label="IVA deducible estimado" value={formatEuros(totals.paid)} />
        <StatCard
          label={totals.toPay < 0 ? 'A compensar' : 'A ingresar'}
          value={formatEuros(Math.abs(totals.toPay))}
        />
      </div>
      <div>
        <h2 className="text-sm font-semibold">IVA por trimestre · Modelo 303</h2>
        <p className="text-muted-foreground text-sm">
          Estimación según el periodo fiscal de las facturas recibidas y la fecha del resto de
          apuntes. Revisa la deducibilidad con tu gestoría.
        </p>
        {partial ? (
          <output className="block text-sm font-medium">
            Selección parcial: los importes y el CSV solo incluyen los apuntes filtrados.
          </output>
        ) : null}
      </div>
      {review.length ? (
        <details className="border-warning/40 bg-warning/10 rounded-lg border p-3 text-sm">
          <summary className="cursor-pointer font-medium">
            Facturas en revisión: {review.length} · IVA pendiente de validar
          </summary>
          <ul className="mt-2 space-y-1">
            {review.map((entry) => (
              <li key={entry.id}>
                {entry.documentNumber || entry.concept} · {entry.counterpartyName || entry.date}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <Table aria-label="Bases y cuotas de IVA por trimestre">
        <TableHeader>
          <TableRow>
            <TableHead>Trimestre</TableHead>
            {columns.map(([key, label]) => (
              <TableHead key={key} className="text-right">
                {label}
              </TableHead>
            ))}
            <TableHead className="text-right">Gestoría</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {quarters.map((q) => (
            <TableRow key={q.key}>
              <TableHead scope="row">
                T{q.quarter} {q.year}
              </TableHead>
              {columns.map(([key]) => (
                <TableCell key={key} className="text-right tabular-nums">
                  {formatEuros(q[key])}
                </TableCell>
              ))}
              <TableCell className="text-right">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Descargar libro fiscal ${q.key}`}
                  onPress={() =>
                    downloadBook(
                      ledgerScope(entries, quarterRange(q)).fiscal,
                      `${q.key}-fiscal${partial ? '-filtrado' : ''}`,
                    )
                  }
                >
                  Libro CSV
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
        <TableTotalsFooter
          columnIds={['quarter', ...columns.map(([key]) => key)]}
          label="Total"
          totals={columns.map(([key]) => ({ columnId: key, value: formatEuros(totals[key]) }))}
        />
      </Table>
    </section>
  )
}
